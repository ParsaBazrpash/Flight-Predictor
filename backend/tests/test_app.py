import math

import pytest

from app import MODEL_VERSION, app, create_app
from features import FEATURES
from tests.samples import current_weather, request


def client(predict=lambda _features: 0.25):
    return create_app(predict).test_client()


def test_health_names_the_model():
    response = app.test_client().get("/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok", "modelVersion": MODEL_VERSION}


def test_predict_uses_the_injected_scorer_and_keeps_feature_order():
    seen = {}

    def predict(features):
        seen["features"] = features
        return 0.25

    response = client(predict).post("/predict", json=request(weather=current_weather()))
    assert response.status_code == 200
    body = response.get_json()
    assert body["delayProbability"] == 0.25
    assert body["modelVersion"] == MODEL_VERSION
    assert list(body["features"]) == FEATURES
    assert seen["features"]["carrier"] == "UA"
    assert body["weatherReading"]["kind"] == "current"
    assert "traceback" not in response.get_data(as_text=True)


def test_schedule_and_weather_may_be_null():
    response = client().post("/predict", json=request())
    assert response.status_code == 200
    body = response.get_json()
    assert body["weatherReading"] is None
    assert body["features"]["weather_present_code"] == "no_weather_data"
    assert body["features"]["sched_departures_same_day"] is None


def test_invalid_json_and_shape():
    api = client()
    not_json = api.post("/predict", data=b"not-json", content_type="application/json")
    assert not_json.status_code == 400
    assert not_json.get_json()["error"]["code"] == "VALIDATION_ERROR"

    array = api.post("/predict", json=["nope"])
    assert array.status_code == 400
    assert array.get_json()["error"]["message"] == "Request body must be valid JSON"


def test_a_non_dfw_origin_is_a_validation_error():
    response = client().post("/predict", json=request(origin="DAL"))
    assert response.status_code == 400
    body = response.get_json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "DFW" in body["error"]["message"]


def test_a_scoring_failure_does_not_leak():
    def explode(_features):
        raise RuntimeError("secret weight at /tmp/model.bin")

    response = client(explode).post("/predict", json=request())
    assert response.status_code == 503
    text = response.get_data(as_text=True)
    assert "secret weight" not in text
    assert response.get_json()["error"]["code"] == "PREDICTION_UNAVAILABLE"


def test_unknown_path_uses_the_shared_error_shape():
    response = client().get("/missing")
    assert response.status_code == 404
    assert response.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_oversized_body_is_rejected():
    payload = b"{" + b" " * (1024 * 1024)
    response = client().post("/predict", data=payload, content_type="application/json")
    assert response.status_code == 413
    assert response.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_the_installed_model_returns_a_probability():
    response = app.test_client().post(
        "/predict",
        json=request(
            weather=current_weather(),
            schedule={"departuresSameDay": 800, "sameHourFlightNumbers": ["UA890", "AA1234"]},
        ),
    )
    assert response.status_code == 200
    probability = response.get_json()["delayProbability"]
    assert math.isfinite(probability)
    assert 0 <= probability <= 1
