import math
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

import json
from pathlib import Path

from features import (
    CATEGORICAL_FEATURES,
    FEATURES,
    WEATHER_BLANK,
    InvalidInput,
    along_runway_wind_mps,
    build_model_input,
    cross_runway_wind_mps,
    operating_carrier,
)
from tests.samples import current_weather, departure_epoch, request

MODEL = Path(__file__).resolve().parents[1] / "model"
LOOKUP = json.loads((MODEL / "destination_lookup.json").read_text())
CARRIERS = json.loads((MODEL / "carrier_lookup.json").read_text())


def test_feature_order_matches_the_fitted_model():
    assert FEATURES[0] == "is_weekend"
    assert FEATURES[-1] == "route_carrier"
    assert set(CATEGORICAL_FEATURES) <= set(FEATURES)


def test_operating_carrier_uses_the_number_then_the_block_then_the_brand():
    assert operating_carrier("DL456") == "DL"
    assert operating_carrier("AA1234") == CARRIERS["numbers"]["1234"]
    assert operating_carrier("AA3457") == "MQ"
    assert operating_carrier("AA3000") == CARRIERS["blocks"]["3"]
    assert operating_carrier("AA9000") == "AA"


def test_runway_components_are_unsigned():
    assert along_runway_wind_mps(10, 170) == pytest.approx(10)
    assert cross_runway_wind_mps(10, 170) == pytest.approx(0)


def test_derives_a_dfw_departure_with_current_weather():
    model_input = build_model_input(request(weather=current_weather(), schedule={
        "departuresSameDay": 10,
        "sameHourFlightNumbers": ["AA3457", "UA100", "UA100", "DL50"],
    }))
    features = model_input.features
    assert list(features) == FEATURES

    # 23:30Z on 7 Nov 2026 is 17:30 CST, a Saturday.
    minutes = 17 * 60 + 30
    assert features["scheduled_dep_minutes_since_midnight"] == minutes
    assert features["is_weekend"] == 1
    assert features["month_cos"] == pytest.approx(math.cos(2 * math.pi * 11 / 12))
    assert features["dow_cos"] == pytest.approx(math.cos(2 * math.pi * 6 / 7))
    assert features["dep_minute_of_day_sin"] == pytest.approx(math.sin(2 * math.pi * minutes / 1440))
    assert features["dep_minute_of_day_cos"] == pytest.approx(math.cos(2 * math.pi * minutes / 1440))

    assert features["carrier"] == "UA"
    assert features["carrier_flight"] == "UA_890"
    assert features["route_carrier"] == "ORD_UA"
    assert features["distance_miles"] == LOOKUP["ORD"]["distanceMiles"]
    arrival = datetime(2026, 11, 8, 1, 55, tzinfo=timezone.utc).astimezone(ZoneInfo("America/Chicago"))
    assert features["scheduled_arrival_minutes_since_midnight"] == arrival.hour * 60 + arrival.minute

    # AA3457 is Envoy, so only the two United numbers count, once each.
    assert features["sched_departures_same_hour_carrier"] == 2
    assert features["sched_departures_same_day"] == 10

    assert features["weather_temp_c"] == 21
    assert features["weather_dewpoint_c"] == 11
    assert features["weather_dewpoint_spread_c"] == 10
    assert features["weather_wind_speed_mps"] == pytest.approx(10)
    assert features["weather_wind_dir_deg"] == 180
    assert features["weather_wind_calm"] == 0
    assert features["weather_wind_gust_mps"] is None  # 20 kph is under NOAA's gust floor
    assert features["weather_precip_mm"] == 2.5
    assert features["weather_precip_period_h"] == 1
    assert features["weather_precip_rate_mm_per_h"] == pytest.approx(2.5)
    assert features["weather_present_code"] == "61"
    assert features["weather_ceiling_m"] is None
    assert features["weather_wind_along_runway_mps"] == pytest.approx(along_runway_wind_mps(10, 180))
    assert features["weather_wind_cross_runway_mps"] == pytest.approx(cross_runway_wind_mps(10, 180))

    assert model_input.reading["kind"] == "current"
    assert model_input.reading["conditionCode"] == 1183
    assert model_input.reading["conditionText"] == "Light rain"
    assert model_input.reading["time"].endswith("Z")


def test_arrival_time_uses_the_destination_zone():
    model_input = build_model_input(request(destination="DEN"))
    arrival = datetime(2026, 11, 8, 1, 55, tzinfo=timezone.utc).astimezone(ZoneInfo("America/Denver"))
    features = model_input.features
    assert features["distance_miles"] == LOOKUP["DEN"]["distanceMiles"]
    assert features["scheduled_arrival_minutes_since_midnight"] == arrival.hour * 60 + arrival.minute
    assert features["route_carrier"] == "DEN_UA"


def test_unknown_destination_and_missing_weather_stay_blank():
    model_input = build_model_input(request(destination="ZZZ"))
    features = model_input.features
    assert features["distance_miles"] is None
    assert features["scheduled_arrival_minutes_since_midnight"] is None
    assert features["weather_present_code"] == WEATHER_BLANK
    assert model_input.reading is None
    assert features["sched_departures_same_day"] is None


def test_calm_wind_and_north_rounding():
    calm = build_model_input(request(weather=current_weather(wind_kph=3, wind_degree=4, gust_kph=0, precip_mm=0)))
    assert calm.features["weather_wind_calm"] == 1
    assert calm.features["weather_wind_speed_mps"] == 0
    assert calm.features["weather_wind_dir_deg"] is None
    assert calm.features["weather_wind_along_runway_mps"] == 0
    assert calm.features["weather_wind_cross_runway_mps"] == 0

    north = build_model_input(request(weather=current_weather(wind_degree=5)))
    assert north.features["weather_wind_dir_deg"] == 360


def test_a_forecast_hour_is_used_when_departure_is_later():
    epoch = departure_epoch()
    target = epoch // 3600 * 3600
    weather = {
        "location": {"name": "Dallas", "localtime_epoch": epoch - 10 * 3600},
        "current": {"last_updated_epoch": epoch - 10 * 3600, "temp_c": 1, "condition": {"code": 1000, "text": "Clear"}},
        "forecast": {
            "forecastday": [
                {
                    "hour": [
                        {
                            "time_epoch": target,
                            "temp_c": 15,
                            "wind_kph": 0,
                            "precip_mm": 0,
                            "condition": {"code": 1000, "text": "Sunny"},
                        }
                    ]
                }
            ]
        },
    }
    model_input = build_model_input(request(weather=weather))
    assert model_input.reading["kind"] == "forecast"
    assert model_input.features["weather_temp_c"] == 15
    assert model_input.features["weather_present_code"] == "none"


def test_a_departure_past_the_forecast_is_scored_without_weather():
    epoch = departure_epoch()
    weather = {
        "location": {"name": "Dallas", "localtime_epoch": epoch - 10 * 3600},
        "current": {"last_updated_epoch": epoch - 10 * 3600},
        "forecast": {"forecastday": [{"hour": [{"time_epoch": epoch - 3600}]}]},
    }
    model_input = build_model_input(request(weather=weather))
    assert model_input.reading is None
    assert model_input.features["weather_present_code"] == WEATHER_BLANK


@pytest.mark.parametrize(
    "body",
    [
        request(origin="DAL"),
        request(flightNumber="not a flight"),
        request(scheduledDeparture="2026-11-07T23:30:00"),
        request(scheduledDeparture="1999-11-07T23:30:00Z"),
        {"flight": [], "schedule": None, "weather": None},
        request(schedule={"departuresSameDay": 1, "sameHourFlightNumbers": ["AA1", "UA2"]}),
        request(weather=current_weather(wind_kph=True)),
        request(weather=current_weather(temp_c=float("nan"))),
    ],
)
def test_rejects_input_the_model_must_not_score(body):
    with pytest.raises(InvalidInput):
        build_model_input(body)
