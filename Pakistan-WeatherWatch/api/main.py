"""Pakistan WeatherWatch — Project 2 inference API (FastAPI).

Serves the previously trained next-day maximum temperature pipeline
(models/weather_next_day_temperature_pipeline.joblib) over HTTP so the
WeatherWatch web dashboard can offer ML predictions without users running
Python scripts.

The API does NOT retrain, modify or re-engineer anything. It reproduces the
exact feature contract defined by src/train_model.py:

    MODEL_FEATURES = [
        "year", "month", "day",                      # calendar of the prediction day
        "previous_day_temperature_max",
        "previous_day_temperature_min",
        "previous_day_temperature_mean",
        "previous_day_precipitation",
        "previous_day_rain",
        "previous_day_wind_speed_max",
        "previous_day_wind_gusts_max",
        "city",                                      # one-hot encoded by the pipeline
    ]

Run from the Pakistan-WeatherWatch folder:
    python -m uvicorn api.main:app --reload --port 8005
"""
from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, model_validator

# ---------- paths (same layout as train_model.py) ----------

BASE_DIR = Path(__file__).resolve().parent.parent  # Pakistan-WeatherWatch/
MODEL_PATH = BASE_DIR / "models" / "weather_next_day_temperature_pipeline.joblib"
METRICS_PATH = BASE_DIR / "reports" / "ml_evaluation.json"

# ---------- model contract (mirrors src/train_model.py, do not reorder) ----------

FEATURE_ORDER = [
    "year",
    "month",
    "day",
    "previous_day_temperature_max",
    "previous_day_temperature_min",
    "previous_day_temperature_mean",
    "previous_day_precipitation",
    "previous_day_rain",
    "previous_day_wind_speed_max",
    "previous_day_wind_gusts_max",
    "city",
]

# Training period of the model (used only to warn about extrapolation).
TRAIN_START = date(2024, 1, 2)  # first date with a previous-day record
TRAIN_END = date(2025, 12, 31)

DISCLAIMER = (
    "This value is a machine-learning estimate produced by a Random Forest model "
    "trained on historical data (2024-2025). It is NOT a guaranteed weather forecast."
)

# ---------- request / response models ----------

CityName = Literal["Lahore", "Karachi", "Islamabad", "Peshawar", "Quetta"]


class PredictionRequest(BaseModel):
    """Previous-day weather observations for one city plus the target date."""

    model_config = ConfigDict(allow_inf_nan=False)

    city: CityName
    target_date: date

    previous_day_temperature_max: float = Field(..., ge=-50, le=60, description="°C")
    previous_day_temperature_min: float = Field(..., ge=-50, le=60, description="°C")
    previous_day_temperature_mean: float = Field(..., ge=-50, le=60, description="°C")
    previous_day_precipitation: float = Field(..., ge=0, le=500, description="mm")
    previous_day_rain: float = Field(..., ge=0, le=500, description="mm")
    previous_day_wind_speed_max: float = Field(..., ge=0, le=80, description="km/h")
    previous_day_wind_gusts_max: float = Field(..., ge=0, le=120, description="km/h")

    @model_validator(mode="after")
    def validate_temperature_range(self) -> "PredictionRequest":
        """Same physical rule Project 1's validator.py enforces for ETL records."""
        if self.previous_day_temperature_min > self.previous_day_temperature_max:
            raise ValueError(
                "previous_day_temperature_min cannot exceed previous_day_temperature_max"
            )
        return self


class ModelPerformance(BaseModel):
    cv_mae_c: float | None = None
    test_mae_c: float | None = None
    test_rmse_c: float | None = None
    test_r2: float | None = None
    best_parameters: dict | None = None


class PredictionResponse(BaseModel):
    city: str
    target_date: date
    previous_day_date: date
    predicted_temperature_max_c: float
    model_performance: ModelPerformance
    notes: list[str] = []
    disclaimer: str


# ---------- lazy singletons ----------

_model = None
_metrics: dict | None = None


def get_model():
    """Load the saved pipeline once; raise 503 when the file is unusable."""
    global _model
    if _model is None:
        if not MODEL_PATH.exists():
            raise HTTPException(
                status_code=503,
                detail=(
                    "Trained model not found at models/weather_next_day_temperature_pipeline.joblib. "
                    "Run 'python -m src.train_model' inside Pakistan-WeatherWatch first."
                ),
            )
        try:
            _model = joblib.load(MODEL_PATH)
        except Exception as exc:  # version mismatch, corrupted file, ...
            raise HTTPException(
                status_code=503,
                detail=f"Model could not be loaded: {exc}",
            ) from exc
    return _model


def get_metrics() -> dict | None:
    global _metrics
    if _metrics is None:
        if METRICS_PATH.exists():
            try:
                _metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
            except Exception:
                _metrics = {}
        else:
            _metrics = {}
    return _metrics


# ---------- app ----------

app = FastAPI(
    title="Pakistan WeatherWatch — ML Prediction API",
    description=(
        "Project 2: next-day maximum temperature estimation using the previous "
        "day's weather (scikit-learn Random Forest pipeline)."
    ),
    version="1.0.0",
)

# Local development convenience: the dashboard may call this service directly
# (http://localhost:8005) when no reverse proxy is in front of both apps.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict:
    model_loaded = MODEL_PATH.exists()
    return {
        "status": "ok" if model_loaded else "degraded",
        "model_loaded": model_loaded,
        "model_path": str(MODEL_PATH.relative_to(BASE_DIR)),
        "cities": ["Lahore", "Karachi", "Islamabad", "Peshawar", "Quetta"],
    }


@app.get("/model-info")
def model_info() -> dict:
    metrics = get_metrics()
    return {
        "target": "temperature_max",
        "unit": "°C",
        "feature_order": FEATURE_ORDER,
        "training_period": {"start": str(TRAIN_START), "end": str(TRAIN_END)},
        "performance": {
            "cv_mae_c": metrics.get("best_cross_validation_mae"),
            "test_mae_c": metrics.get("held_out_test_mae"),
            "test_rmse_c": metrics.get("held_out_test_rmse"),
            "test_r2": metrics.get("held_out_test_r2"),
            "best_parameters": metrics.get("best_parameters"),
        },
    }


@app.post("/predict", response_model=PredictionResponse)
def predict(request: PredictionRequest) -> PredictionResponse:
    model = get_model()
    metrics = get_metrics()

    # Build exactly one row with the pipeline's expected feature names/order.
    row = pd.DataFrame(
        [
            {
                "year": request.target_date.year,
                "month": request.target_date.month,
                "day": request.target_date.day,
                "previous_day_temperature_max": request.previous_day_temperature_max,
                "previous_day_temperature_min": request.previous_day_temperature_min,
                "previous_day_temperature_mean": request.previous_day_temperature_mean,
                "previous_day_precipitation": request.previous_day_precipitation,
                "previous_day_rain": request.previous_day_rain,
                "previous_day_wind_speed_max": request.previous_day_wind_speed_max,
                "previous_day_wind_gusts_max": request.previous_day_wind_gusts_max,
                "city": request.city,
            }
        ]
    )[FEATURE_ORDER]

    try:
        prediction = float(model.predict(row)[0])
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Inference failed: {exc}",
        ) from exc

    notes: list[str] = []
    if request.target_date < TRAIN_START or request.target_date > TRAIN_END:
        notes.append(
            f"The selected date falls outside the model's training period "
            f"({TRAIN_START.isoformat()} to {TRAIN_END.isoformat()}); treat the "
            "estimate as an extrapolation with reduced reliability."
        )

    performance = ModelPerformance(
        cv_mae_c=metrics.get("best_cross_validation_mae"),
        test_mae_c=metrics.get("held_out_test_mae"),
        test_rmse_c=metrics.get("held_out_test_rmse"),
        test_r2=metrics.get("held_out_test_r2"),
        best_parameters=metrics.get("best_parameters"),
    )

    return PredictionResponse(
        city=request.city,
        target_date=request.target_date,
        previous_day_date=request.target_date - timedelta(days=1),
        predicted_temperature_max_c=round(prediction, 2),
        model_performance=performance,
        notes=notes,
        disclaimer=DISCLAIMER,
    )
