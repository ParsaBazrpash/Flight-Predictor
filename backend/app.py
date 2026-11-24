"""
Flask service hosting the delay model.

    GET  /health    is the service up, and which model version
    POST /predict   {flight, schedule, weather} -> delay probability

Errors use the same {error: {code, message}} shape as src/lib/contracts.ts. As in
Security NFR 4, the real cause is logged here and never sent to the client.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

from features import (
    CATEGORICAL_FEATURES,
    FEATURES,
    ForecastOutOfRange,
    InvalidInput,
    build_model_input,
)
from model.delay_model import MODEL_VERSION, apply_catboost_model

# A three-day forecast.json is roughly 100 KB.
MAX_BODY_BYTES = 1024 * 1024

# The exported model takes two lists, each in the order the model was fitted on.
NUMERIC_INPUTS = [name for name in FEATURES if name not in CATEGORICAL_FEATURES]
CATEGORICAL_INPUTS = [name for name in FEATURES if name in CATEGORICAL_FEATURES]


def _number_or_blank(value) -> float:
    # The model reads NaN as blank. Features keep None, since NaN is not valid JSON.
    return math.nan if value is None else float(value)


def delay_probability(features: dict) -> float:
    score = apply_catboost_model(
        [_number_or_blank(features[name]) for name in NUMERIC_INPUTS],
        [str(features[name]) for name in CATEGORICAL_INPUTS],
    )
    return 1 / (1 + math.exp(-score))


def _fail(code: str, message: str, status: int):
    return jsonify(error={"code": code, "message": message}), status


def create_app(predict=delay_probability) -> Flask:
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = MAX_BODY_BYTES
    # Keep the model's feature order in responses.
    app.json.sort_keys = False

    @app.get("/health")
    def health():
        return jsonify(status="ok", modelVersion=MODEL_VERSION)

    @app.post("/predict")
    def predict_delay():
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return _fail("VALIDATION_ERROR", "Request body must be valid JSON", 400)

        try:
            model_input = build_model_input(body)
        except InvalidInput as cause:
            return _fail("VALIDATION_ERROR", str(cause), 400)
        except ForecastOutOfRange as cause:
            return _fail("FORECAST_OUT_OF_RANGE", str(cause), 404)

        try:
            probability = predict(model_input.features)
        except Exception:
            app.logger.exception("predict failed")
            return _fail("PREDICTION_UNAVAILABLE", "Predictions are temporarily unavailable.", 503)

        return jsonify(
            delayProbability=probability,
            modelVersion=MODEL_VERSION,
            generatedAt=datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            weatherReading=model_input.reading,
            features=model_input.features,
        )

    @app.errorhandler(HTTPException)
    def http_error(error: HTTPException):
        return _fail("VALIDATION_ERROR", error.name, error.code or 400)

    @app.errorhandler(Exception)
    def unexpected_error(error: Exception):
        app.logger.exception("unhandled error")
        return _fail("PREDICTION_UNAVAILABLE", "Predictions are temporarily unavailable.", 503)

    return app


app = create_app()
