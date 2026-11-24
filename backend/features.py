"""
Turns a flight plus a WeatherAPI.com forecast.json response into the 27 inputs the
delay model was trained on.

The model came without its training code, so the definitions here are inferred: of
the candidates for each cyclical feature, the one kept scores clearly best on the
years the model trained on. model-training/install_model.py evaluates the installed
model through derive_features(), so the two cannot drift apart.
"""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

# Order matters: this is the column order the model was fitted on.
FEATURES = [
    "is_weekend",
    "scheduled_dep_minutes_since_midnight",
    "carrier",
    "distance_miles",
    "weather_temp_c",
    "weather_dewpoint_c",
    "weather_wind_dir_deg",
    "weather_wind_speed_mps",
    "weather_wind_gust_mps",
    "weather_ceiling_m",
    "weather_precip_mm",
    "weather_precip_period_h",
    "weather_present_code",
    "scheduled_arrival_minutes_since_midnight",
    "weather_wind_calm",
    "weather_dewpoint_spread_c",
    "weather_precip_rate_mm_per_h",
    "weather_wind_along_runway_mps",
    "weather_wind_cross_runway_mps",
    "dep_minute_of_day_sin",
    "dep_minute_of_day_cos",
    "month_cos",
    "dow_cos",
    "sched_departures_same_hour_carrier",
    "sched_departures_same_day",
    "carrier_flight",
    "route_carrier",
]
CATEGORICAL_FEATURES = ["carrier", "weather_present_code", "carrier_flight", "route_carrier"]

MODEL_DIR = Path(__file__).resolve().parent / "model"
CARRIER_LOOKUP_PATH = MODEL_DIR / "carrier_lookup.json"
DESTINATION_LOOKUP_PATH = MODEL_DIR / "destination_lookup.json"

# The training data is DFW departures only, and the crosswind is relative to a
# DFW runway. Any other origin would get a confident, meaningless answer.
SUPPORTED_ORIGIN = "DFW"
LOCAL_TZ = ZoneInfo("America/Chicago")

# Runway 17/35. Reproduces the notebook's crosswind values to six decimals.
RUNWAY_HEADING_DEG = 170
NO_WEATHER = "none"
# What the training data holds when there is no weather at all.
WEATHER_BLANK = "no_weather_data"

# How NOAA reports wind, which WeatherAPI does not follow: winds under 3 knots are
# recorded as calm, with no direction; direction is in tens of degrees, with north
# as 360, never 0; and a gust is reported only from 7.2 m/s up.
CALM_BELOW_MPS = 1.5
MIN_GUST_MPS = 7.2
# WeatherAPI precipitation is per hour. NOAA's is per period, almost always one hour.
PRECIP_PERIOD_H = 1

# More than DFW has ever scheduled in an hour.
MAX_SAME_HOUR_FLIGHTS = 300
# Above any real input, epoch seconds this century included.
MAX_NUMBER = 4e9

FLIGHT_NUMBER = r"[A-Z0-9]{2}\d{1,4}"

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


@dataclass(frozen=True)
class ModelInput:
    features: dict
    # None when there is no weather for the departure.
    reading: dict | None


def cross_runway_wind_mps(speed_mps: float, direction_deg: float) -> float:
    return speed_mps * abs(math.sin(math.radians(direction_deg - RUNWAY_HEADING_DEG)))


@dataclass(frozen=True)
class Conditions:
    """Weather as the model was trained on it. None is blank, which the model accepts."""

    temp_c: float | None
    dewpoint_c: float | None
    wind_dir_deg: float | None
    wind_speed_mps: float | None
    wind_gust_mps: float | None
    ceiling_m: float | None
    precip_mm: float | None
    precip_period_h: float | None
    present_code: str


NO_CONDITIONS = Conditions(None, None, None, None, None, None, None, None, WEATHER_BLANK)


def along_runway_wind_mps(speed_mps: float, direction_deg: float) -> float:
    return speed_mps * abs(math.cos(math.radians(direction_deg - RUNWAY_HEADING_DEG)))


def _minus(a: float | None, b: float | None) -> float | None:
    return None if a is None or b is None else a - b


def _over(a: float | None, b: float | None) -> float | None:
    return None if a is None or not b else a / b


def derive_features(
    *,
    departure: datetime,
    carrier: str,
    flight_number: int,
    destination: str,
    distance_miles: float | None,
    arrival_minutes: int | None,
    same_hour_carrier: int | None,
    same_day: int | None,
    weather: Conditions,
) -> dict:
    """The model's inputs, None where blank. `departure` is local time at DFW."""
    minutes = departure.hour * 60 + departure.minute
    # Monday = 1 ... Sunday = 7, the BTS convention in the training data.
    day_of_week = departure.isoweekday()
    of_day = 2 * math.pi * minutes / (24 * 60)

    speed, direction = weather.wind_speed_mps, weather.wind_dir_deg
    calm = None if speed is None else int(speed == 0)
    if calm:
        along = cross = 0.0
    elif speed is None or direction is None:
        along = cross = None
    else:
        along = along_runway_wind_mps(speed, direction)
        cross = cross_runway_wind_mps(speed, direction)

    values = {
        "is_weekend": int(day_of_week >= 6),
        "scheduled_dep_minutes_since_midnight": minutes,
        "carrier": carrier,
        "distance_miles": distance_miles,
        "weather_temp_c": weather.temp_c,
        "weather_dewpoint_c": weather.dewpoint_c,
        "weather_wind_dir_deg": direction,
        "weather_wind_speed_mps": speed,
        "weather_wind_gust_mps": weather.wind_gust_mps,
        "weather_ceiling_m": weather.ceiling_m,
        "weather_precip_mm": weather.precip_mm,
        "weather_precip_period_h": weather.precip_period_h,
        "weather_present_code": weather.present_code,
        "scheduled_arrival_minutes_since_midnight": arrival_minutes,
        "weather_wind_calm": calm,
        "weather_dewpoint_spread_c": _minus(weather.temp_c, weather.dewpoint_c),
        "weather_precip_rate_mm_per_h": _over(weather.precip_mm, weather.precip_period_h),
        "weather_wind_along_runway_mps": along,
        "weather_wind_cross_runway_mps": cross,
        "dep_minute_of_day_sin": math.sin(of_day),
        "dep_minute_of_day_cos": math.cos(of_day),
        "month_cos": math.cos(2 * math.pi * departure.month / 12),
        "dow_cos": math.cos(2 * math.pi * day_of_week / 7),
        "sched_departures_same_hour_carrier": same_hour_carrier,
        "sched_departures_same_day": same_day,
        "carrier_flight": f"{carrier}_{flight_number}",
        "route_carrier": f"{destination}_{carrier}",
    }
    return {name: values[name] for name in FEATURES}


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


@lru_cache(maxsize=1)
def _destination_lookup() -> dict:
    return json.loads(DESTINATION_LOOKUP_PATH.read_text())


def _distance_and_arrival(destination: str, arrival: datetime) -> tuple:
    """Blank for a destination the training data never had, rather than a guess."""
    known = _destination_lookup().get(destination)
    if known is None:
        return None, None
    local = arrival.astimezone(ZoneInfo(known["timeZone"]))
    return known["distanceMiles"], local.hour * 60 + local.minute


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


def _number(parent: dict, key: str, minimum: float, maximum: float = MAX_NUMBER) -> float:
    value = parent.get(key)
    # bool is an int in Python.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise InvalidInput(f"{key} must be a number")
    # json.loads accepts NaN, Infinity and integers no float can hold. All fail here.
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


def _time(flight: dict, key: str) -> datetime:
    # This century only: years near 1 and 9999 overflow when converted to local time.
    value = _text(flight, key, r"20\d{2}-\d{2}-\d{2}T.+")
    try:
        # fromisoformat only accepts a trailing Z from Python 3.11.
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise InvalidInput(f"{key} is not valid") from None
    if parsed.tzinfo is None:
        raise InvalidInput(f"{key} must include a UTC offset")
    return parsed


def _flight_numbers(schedule: dict, key: str) -> list:
    value = schedule.get(key)
    if not isinstance(value, list) or len(value) > MAX_SAME_HOUR_FLIGHTS:
        raise InvalidInput(f"{key} must be a list of at most {MAX_SAME_HOUR_FLIGHTS} flight numbers")
    if not all(isinstance(item, str) and re.fullmatch(FLIGHT_NUMBER, item) for item in value):
        raise InvalidInput(f"{key} is not valid")
    return value


def _optional_number(parent: dict, key: str, minimum: float, maximum: float = MAX_NUMBER):
    """Blank when the provider left it out. Still refused when it is nonsense."""
    return None if parent.get(key) is None else _number(parent, key, minimum, maximum)


def _condition(reading: dict) -> tuple:
    """WeatherAPI's condition code and wording, None and empty when it left them out."""
    condition = reading.get("condition")
    if not isinstance(condition, dict):
        return None, ""
    code, text = condition.get("code"), condition.get("text")
    return (
        code if isinstance(code, (int, float)) else None,
        text.strip() if isinstance(text, str) else "",
    )


def _conditions(reading: dict) -> Conditions:
    """A WeatherAPI reading, restated the way NOAA reports it."""
    wind_kph = _optional_number(reading, "wind_kph", 0)
    degree = _optional_number(reading, "wind_degree", 0, 360)
    gust_kph = _optional_number(reading, "gust_kph", 0)
    precip_mm = _optional_number(reading, "precip_mm", 0)

    speed = None if wind_kph is None else wind_kph / KPH_PER_MPS
    gust = None if gust_kph is None else gust_kph / KPH_PER_MPS
    calm = speed is not None and speed < CALM_BELOW_MPS
    return Conditions(
        temp_c=_optional_number(reading, "temp_c", -90, 60),
        dewpoint_c=_optional_number(reading, "dewpoint_c", -90, 60),
        wind_dir_deg=None if calm or degree is None else (round(degree / 10) * 10) % 360 or 360,
        wind_speed_mps=0.0 if calm else speed,
        wind_gust_mps=gust if gust is not None and gust >= MIN_GUST_MPS else None,
        # WeatherAPI has no cloud ceiling. Leaving it blank cost no measurable accuracy.
        ceiling_m=None,
        precip_mm=precip_mm,
        precip_period_h=None if precip_mm is None else PRECIP_PERIOD_H,
        # An unknown code is blank, not "none": that would claim there was no weather.
        present_code=CONDITION_TO_PRESENT_CODE.get(_condition(reading)[0], WEATHER_BLANK),
    )


def _describe(kind: str, epoch: float, reading: dict) -> dict:
    """The reading for display. Fields the provider left out are None."""
    code, text = _condition(reading)
    return {
        "kind": kind,
        "time": datetime.fromtimestamp(epoch, timezone.utc).isoformat().replace("+00:00", "Z"),
        "conditionCode": code if code in CONDITION_TO_PRESENT_CODE else None,
        "conditionText": text,
        "windKph": reading.get("wind_kph"),
        "windDegree": reading.get("wind_degree"),
    }


def _pick_reading(weather: dict, departure: datetime) -> tuple | None:
    """
    Current conditions, or the forecast hour containing the departure. Same rule
    as adapters/weatherapi.ts, so the model reads what the weather tile shows.
    "Now" comes from the response itself: that is when the forecast was issued.
    None when the departure is beyond the forecast.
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
    return None


def build_model_input(body: dict) -> ModelInput:
    """
    Expects {flight, schedule, weather}, where weather is a forecast.json response
    exactly as WeatherAPI.com returns it. Unknown fields are ignored. Schedule and
    weather may be null: the model scores the flight with those inputs blank.
    """
    flight = _object(body, "flight")

    if _text(flight, "origin", r"[A-Z]{3}") != SUPPORTED_ORIGIN:
        raise InvalidInput(f"The model only covers {SUPPORTED_ORIGIN} departures")
    flight_number = _text(flight, "flightNumber", FLIGHT_NUMBER)
    carrier = operating_carrier(flight_number)
    destination = _text(flight, "destination", r"[A-Z]{3}")
    departure = _time(flight, "scheduledDeparture")
    distance_miles, arrival_minutes = _distance_and_arrival(
        destination, _time(flight, "scheduledArrival")
    )

    same_day = same_hour_carrier = None
    if body.get("schedule") is not None:
        schedule = _object(body, "schedule")
        same_day = _count(schedule, "departuresSameDay")
        same_hour = _flight_numbers(schedule, "sameHourFlightNumbers")
        if len(same_hour) > same_day:
            raise InvalidInput("sameHourFlightNumbers cannot outnumber departuresSameDay")
        # The training counts include the flight itself, which a listing may leave out.
        same_hour_carrier = sum(
            operating_carrier(number) == carrier for number in {*same_hour, flight_number}
        )

    picked = None
    if body.get("weather") is not None:
        picked = _pick_reading(_object(body, "weather"), departure)

    features = derive_features(
        departure=departure.astimezone(LOCAL_TZ),
        carrier=carrier,
        flight_number=int(flight_number[2:]),
        destination=destination,
        distance_miles=distance_miles,
        arrival_minutes=arrival_minutes,
        same_hour_carrier=same_hour_carrier,
        same_day=same_day,
        weather=NO_CONDITIONS if picked is None else _conditions(picked[2]),
    )
    return ModelInput(features=features, reading=None if picked is None else _describe(*picked))
