"""
Turns a flight plus a WeatherAPI.com forecast.json response into the eight inputs
the delay model was trained on.

The training script imports the same definitions, so the features the model learned
from and the features it is served cannot drift apart. The definitions were
checked against the values printed in rtx_flightPredictor_refined.ipynb.
"""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

# Order matters: this is the column order the model was fitted on.
FEATURES = [
    "near_holiday_3d",
    "day_of_week",
    "weather_present_code",
    "weather_wind_cross_runway_mps",
    "sched_departures_same_hour",
    "sched_departures_same_day",
    "carrier",
    "destination",
]
CATEGORICAL_FEATURES = ["carrier", "weather_present_code", "destination"]

CARRIER_LOOKUP_PATH = Path(__file__).resolve().parent / "model" / "carrier_lookup.json"

# The training data is DFW departures only, and the crosswind is relative to a
# DFW runway. Any other origin would get a confident, meaningless answer.
SUPPORTED_ORIGIN = "DFW"
LOCAL_TZ = ZoneInfo("America/Chicago")

# Runway 17/35. Reproduces the notebook's crosswind values to six decimals.
RUNWAY_HEADING_DEG = 170
HOLIDAY_WINDOW_DAYS = 3
NO_WEATHER = "none"

KPH_PER_MPS = 3.6
HOUR_S = 3600
# Mirrors adapters/weatherapi.ts: a time this close to now reads current conditions.
NOW_WINDOW_S = HOUR_S

# NOAA present-weather code the model saw at DFW -> WeatherAPI condition codes
# (https://www.weatherapi.com/docs/weather_conditions.csv), with the METAR group
# each code stood for. Built by cross-tabulating the 2016-2025 NOAA records for
# station 72259003927 against their METAR text, not from the WMO tables, which
# disagree with this data: at DFW 63 is +RA and 65 is RA, the reverse of WMO 4677.
# Thunder with rain is coded as the rain, so that is what the model learned.
#
# Judgement calls with no METAR equivalent: "possible"/"nearby" codes (1063, 1066,
# 1069, 1072) take their lightest precipitation, as the weather tile's mapCode
# does, and sand or dust storms (1021-1027) take blowing dust.
_PRESENT_CODE_CONDITIONS = {
    NO_WEATHER: (1000, 1003, 1006, 1009),  # clear through overcast
    "4": (1015, 1033, 1045, 1048),  # DU, smoke
    "5": (1012, 1036, 1039, 1042),  # HZ
    "10": (1030,),  # BR
    "12": (1087,),  # VCTS
    "27": (1018, 1021, 1024, 1027),  # BLDU
    "30": (1135, 1147),  # FG
    "51": (1150, 1153),  # -DZ
    "54": (1072, 1168, 1171),  # FZDZ
    "61": (1063, 1180, 1183, 1240, 1273),  # -RA, -SHRA, -TSRA
    "63": (1192, 1195, 1246, 1276),  # +RA, +SHRA, +TSRA
    "64": (1198, 1201),  # FZRA
    "65": (1186, 1189, 1243),  # RA, SHRA
    "71": (1066, 1114, 1210, 1213, 1255, 1279),  # -SN
    "73": (1117, 1216, 1219, 1222, 1225, 1258, 1282),  # SN, +SN
    "79": (1069, 1204, 1207, 1237, 1249, 1252, 1261, 1264),  # PL
}
CONDITION_TO_PRESENT_CODE = {
    condition: code
    for code, conditions in _PRESENT_CODE_CONDITIONS.items()
    for condition in conditions
}


class InvalidInput(ValueError):
    """The caller's request is at fault. The message is safe to return."""


class ForecastOutOfRange(Exception):
    """The departure is beyond the forecast. An expected outcome, not a failure."""


@dataclass(frozen=True)
class ModelInput:
    features: dict
    reading: dict


def cross_runway_wind_mps(speed_mps: float, direction_deg: float) -> float:
    return speed_mps * abs(math.sin(math.radians(direction_deg - RUNWAY_HEADING_DEG)))


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    first = date(year, month, 1)
    return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (n - 1))


def _observed(day: date) -> date:
    """A holiday on a weekend is observed on the closest Friday or Monday."""
    return day + timedelta(days={5: -1, 6: 1}.get(day.weekday(), 0))


def _federal_holidays(year: int) -> list:
    monday, thursday = 0, 3
    may_31 = date(year, 5, 31)
    fixed = [(1, 1), (7, 4), (11, 11), (12, 25)] + ([(6, 19)] if year >= 2021 else [])
    return [_observed(date(year, month, day)) for month, day in fixed] + [
        _nth_weekday(year, 1, monday, 3),  # Martin Luther King Jr. Day
        _nth_weekday(year, 2, monday, 3),  # Presidents' Day
        may_31 - timedelta(days=may_31.weekday()),  # Memorial Day, the last Monday
        _nth_weekday(year, 9, monday, 1),  # Labor Day
        _nth_weekday(year, 10, monday, 2),  # Columbus Day
        _nth_weekday(year, 11, thursday, 4),  # Thanksgiving
    ]


@lru_cache(maxsize=None)
def _dates_near_a_holiday(year: int) -> frozenset:
    # New Year's Day and its observed date reach across the year boundary.
    holidays = [day for y in (year - 1, year, year + 1) for day in _federal_holidays(y)]
    return frozenset(
        holiday + timedelta(days=offset)
        for holiday in holidays
        for offset in range(-HOLIDAY_WINDOW_DAYS, HOLIDAY_WINDOW_DAYS + 1)
    )


def near_holiday_3d(day: date) -> int:
    return int(day in _dates_near_a_holiday(day.year))


@lru_cache(maxsize=1)
def _carrier_lookup() -> dict:
    return json.loads(CARRIER_LOOKUP_PATH.read_text())


def operating_carrier(flight_number: str) -> str:
    """
    The airline flying the aircraft, which is what the model learned. Flight APIs
    show the brand on the ticket instead: an Envoy flight (MQ) arrives as AA3457, and
    no field names the operator before about an hour out. So AA numbers are looked up
    in who flew them last, then by number block. Other brands keep their own code;
    almost none of their DFW flights are regional.
    """
    brand, number = flight_number[:2], int(flight_number[2:])
    if brand != "AA":
        return brand
    lookup = _carrier_lookup()
    return lookup["numbers"].get(str(number)) or lookup["blocks"].get(str(number // 1000), brand)


def _object(parent: dict, key: str) -> dict:
    value = parent.get(key)
    if not isinstance(value, dict):
        raise InvalidInput(f"{key} must be an object")
    return value


def _objects(parent: dict, key: str) -> list:
    value = parent.get(key)
    if not isinstance(value, list) or not all(isinstance(item, dict) for item in value):
        raise InvalidInput(f"{key} must be a list of objects")
    return value


def _number(parent: dict, key: str, minimum: float, maximum: float = math.inf) -> float:
    value = parent.get(key)
    # bool is an int in Python, and json.loads accepts NaN.
    if isinstance(value, bool) or not isinstance(value, (int, float)) or math.isnan(value):
        raise InvalidInput(f"{key} must be a number")
    if not minimum <= value <= maximum:
        raise InvalidInput(f"{key} is out of range")
    return value


def _count(parent: dict, key: str) -> int:
    value = _number(parent, key, 0)
    if int(value) != value:
        raise InvalidInput(f"{key} must be a whole number")
    return int(value)


def _text(parent: dict, key: str, pattern: str) -> str:
    value = parent.get(key)
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise InvalidInput(f"{key} is not valid")
    return value


def _departure_time(flight: dict) -> datetime:
    value = _text(flight, "scheduledDeparture", r"\d{4}-\d{2}-\d{2}T.+")
    try:
        # fromisoformat only accepts a trailing Z from Python 3.11.
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise InvalidInput("scheduledDeparture is not valid") from None
    if parsed.tzinfo is None:
        raise InvalidInput("scheduledDeparture must include a UTC offset")
    return parsed


def _pick_reading(weather: dict, departure: datetime) -> tuple:
    """
    Current conditions, or the forecast hour containing the departure. Same rule
    as adapters/weatherapi.ts, so the model reads what the weather tile shows.
    "Now" comes from the response itself: that is when the forecast was issued.
    """
    now = _number(_object(weather, "location"), "localtime_epoch", 0)
    at = int(departure.timestamp())
    if at - now <= NOW_WINDOW_S:
        current = _object(weather, "current")
        return "current", _number(current, "last_updated_epoch", 0), current

    target = at // HOUR_S * HOUR_S
    for day in _objects(_object(weather, "forecast"), "forecastday"):
        for hour in _objects(day, "hour"):
            if hour.get("time_epoch") == target:
                return "forecast", target, hour
    raise ForecastOutOfRange("Forecast not available for this departure time.")


def build_model_input(body: dict) -> ModelInput:
    """
    Expects {flight, schedule, weather}, where weather is a forecast.json response
    exactly as WeatherAPI.com returns it. Unknown fields are ignored.
    """
    flight = _object(body, "flight")
    schedule = _object(body, "schedule")
    weather = _object(body, "weather")

    if _text(flight, "origin", r"[A-Z]{3}") != SUPPORTED_ORIGIN:
        raise InvalidInput(f"The model only covers {SUPPORTED_ORIGIN} departures")
    carrier = operating_carrier(_text(flight, "flightNumber", r"[A-Z0-9]{2}\d{1,4}"))
    destination = _text(flight, "destination", r"[A-Z]{3}")
    departure = _departure_time(flight)
    local_day = departure.astimezone(LOCAL_TZ).date()

    same_hour = _count(schedule, "departuresSameHour")
    same_day = _count(schedule, "departuresSameDay")
    if same_hour > same_day:
        raise InvalidInput("departuresSameHour cannot exceed departuresSameDay")

    kind, reading_epoch, reading = _pick_reading(weather, departure)
    condition = _object(reading, "condition")
    condition_code = _number(condition, "code", 0)
    if condition_code not in CONDITION_TO_PRESENT_CODE:
        # Guessing "no weather" here would be a silent wrong answer.
        raise InvalidInput("Unknown weather condition code")
    wind_kph = _number(reading, "wind_kph", 0)
    wind_degree = _number(reading, "wind_degree", 0, 360)

    features = {
        "near_holiday_3d": near_holiday_3d(local_day),
        # Monday = 1 ... Sunday = 7, the BTS convention in the training data.
        "day_of_week": local_day.isoweekday(),
        "weather_present_code": CONDITION_TO_PRESENT_CODE[condition_code],
        "weather_wind_cross_runway_mps": cross_runway_wind_mps(wind_kph / KPH_PER_MPS, wind_degree),
        "sched_departures_same_hour": same_hour,
        "sched_departures_same_day": same_day,
        "carrier": carrier,
        "destination": destination,
    }
    return ModelInput(
        features=features,
        reading={
            "kind": kind,
            "time": datetime.fromtimestamp(reading_epoch, timezone.utc)
            .isoformat()
            .replace("+00:00", "Z"),
            "conditionCode": int(condition_code),
            "conditionText": str(condition.get("text") or "").strip(),
            "windKph": wind_kph,
            "windDegree": wind_degree,
        },
    )
