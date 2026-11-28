"""Shared request bodies for the model-service tests."""

from datetime import datetime, timezone

ORD_DEPARTURE = "2026-11-07T23:30:00Z"
ORD_ARRIVAL = "2026-11-08T01:55:00Z"


def flight(**overrides) -> dict:
    body = {
        "origin": "DFW",
        "flightNumber": "UA890",
        "destination": "ORD",
        "scheduledDeparture": ORD_DEPARTURE,
        "scheduledArrival": ORD_ARRIVAL,
    }
    body.update(overrides)
    return body


def request(*, schedule=None, weather=None, **flight_overrides) -> dict:
    return {"flight": flight(**flight_overrides), "schedule": schedule, "weather": weather}


def departure_epoch() -> int:
    return int(datetime.fromisoformat(ORD_DEPARTURE.replace("Z", "+00:00")).timestamp())


def current_weather(**reading) -> dict:
    """A forecast.json close enough to departure that the model reads current conditions."""
    epoch = departure_epoch()
    current = {
        "last_updated_epoch": epoch - 60,
        "temp_c": 21,
        "dewpoint_c": 11,
        "wind_kph": 36,
        "wind_degree": 175,
        "gust_kph": 20,
        "precip_mm": 2.5,
        "condition": {"code": 1183, "text": " Light rain "},
    }
    current.update(reading)
    return {
        "location": {"name": "Dallas", "localtime_epoch": epoch - 100},
        "current": current,
        "forecast": {"forecastday": []},
    }
