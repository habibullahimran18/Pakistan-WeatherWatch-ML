"""Train and evaluate Project 2's next-day weather regression pipeline.

For each city, the model uses the previous day's weather measurements and
calendar/city information to estimate the current day's maximum temperature.
The final test period is later in time than the training period.
"""
from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = BASE_DIR / "data" / "processed" / "weather_clean.csv"
MODEL_DIR = BASE_DIR / "models"
MODEL_PATH = MODEL_DIR / "weather_next_day_temperature_pipeline.joblib"
REPORT_DIR = BASE_DIR / "reports"
METRICS_PATH = REPORT_DIR / "ml_evaluation.json"
PREDICTIONS_PATH = REPORT_DIR / "ml_test_predictions.csv"

TARGET = "temperature_max"
PREVIOUS_DAY_COLUMNS = [
    "temperature_max",
    "temperature_min",
    "temperature_mean",
    "precipitation",
    "rain",
    "wind_speed_max",
    "wind_gusts_max",
]
LAG_FEATURES = [f"previous_day_{column}" for column in PREVIOUS_DAY_COLUMNS]
NUMERIC_FEATURES = ["year", "month", "day"] + LAG_FEATURES
CATEGORICAL_FEATURES = ["city"]
MODEL_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES


def load_dataset() -> pd.DataFrame:
    """Load Project 1's CSV and create previous-day features for each city."""
    if not DATA_PATH.exists():
        raise FileNotFoundError(
            f"Cleaned dataset not found: {DATA_PATH}. Run Project 1 first."
        )

    data = pd.read_csv(DATA_PATH)
    required = ["city", "date", TARGET] + PREVIOUS_DAY_COLUMNS
    missing = [column for column in required if column not in data.columns]
    if missing:
        raise ValueError(f"Dataset is missing required columns: {missing}")

    data["date"] = pd.to_datetime(data["date"], errors="coerce")
    data = data.dropna(subset=["date", TARGET]).copy()
    data = data.sort_values(["city", "date"]).reset_index(drop=True)

    # Shift within each city: today's features come from that city's previous day.
    for source_column, lag_column in zip(PREVIOUS_DAY_COLUMNS, LAG_FEATURES):
        data[lag_column] = data.groupby("city")[source_column].shift(1)

    # Calendar features describe the day whose maximum temperature is predicted.
    data["year"] = data["date"].dt.year
    data["month"] = data["date"].dt.month
    data["day"] = data["date"].dt.day

    # The first date for each city has no previous-day weather, so it is excluded.
    data = data.dropna(subset=LAG_FEATURES).copy()
    return data.sort_values(["date", "city"]).reset_index(drop=True)


def build_pipeline() -> Pipeline:
    """Build a single preprocessing + model pipeline."""
    numeric_preprocessing = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    categorical_preprocessing = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore")),
        ]
    )
    preprocessing = ColumnTransformer(
        transformers=[
            ("numeric", numeric_preprocessing, NUMERIC_FEATURES),
            ("categorical", categorical_preprocessing, CATEGORICAL_FEATURES),
        ]
    )
    return Pipeline(
        steps=[
            ("preprocessing", preprocessing),
            ("model", RandomForestRegressor(random_state=42, n_jobs=1)),
        ]
    )


def make_date_grouped_cv_splits(training_dates: pd.Series, n_splits: int = 3):
    """Create expanding-window CV splits without dividing one date across folds."""
    unique_dates = np.array(sorted(training_dates.unique()))
    splitter = TimeSeriesSplit(n_splits=n_splits)
    splits = []
    for train_date_positions, validation_date_positions in splitter.split(unique_dates):
        fold_train_dates = unique_dates[train_date_positions]
        fold_validation_dates = unique_dates[validation_date_positions]
        train_indices = np.flatnonzero(training_dates.isin(fold_train_dates).to_numpy())
        validation_indices = np.flatnonzero(
            training_dates.isin(fold_validation_dates).to_numpy()
        )
        splits.append((train_indices, validation_indices))
    return splits


def train_and_evaluate() -> dict:
    data = load_dataset()

    # Hold out the latest 20% of calendar dates, not a random sample of rows.
    unique_dates = np.array(sorted(data["date"].unique()))
    split_position = int(len(unique_dates) * 0.80)
    if split_position <= 0 or split_position >= len(unique_dates):
        raise ValueError("Not enough unique dates for a chronological train/test split.")
    cutoff_date = pd.Timestamp(unique_dates[split_position])
    training_data = data[data["date"] < cutoff_date].copy().reset_index(drop=True)
    test_data = data[data["date"] >= cutoff_date].copy().reset_index(drop=True)

    X_train = training_data[MODEL_FEATURES]
    y_train = training_data[TARGET]
    X_test = test_data[MODEL_FEATURES]
    y_test = test_data[TARGET]

    cv_splits = make_date_grouped_cv_splits(training_data["date"], n_splits=3)
    pipeline = build_pipeline()
    parameter_grid = {
        "model__n_estimators": [30, 60],
        "model__max_depth": [None, 15],
    }
    search = GridSearchCV(
        estimator=pipeline,
        param_grid=parameter_grid,
        scoring="neg_mean_absolute_error",
        cv=cv_splits,
        n_jobs=1,
        refit=True,
        error_score="raise",
    )

    print("\n========== PROJECT 2: SCIKIT-LEARN ML PIPELINE ==========")
    print(f"Dataset: {DATA_PATH}")
    print(f"Usable rows after lag creation: {len(data)}")
    print(f"Training rows: {len(X_train)}")
    print(f"Held-out test rows: {len(X_test)}")
    print(f"First held-out date: {cutoff_date.date()}")
    print("Task: predict today's maximum temperature using the previous day's weather.")
    print("Running date-grouped 3-fold TimeSeriesSplit GridSearchCV...")

    search.fit(X_train, y_train)
    best_pipeline = search.best_estimator_

    # The final test period was not used by GridSearchCV.
    test_predictions = best_pipeline.predict(X_test)
    mae = float(mean_absolute_error(y_test, test_predictions))
    rmse = float(np.sqrt(mean_squared_error(y_test, test_predictions)))
    r2 = float(r2_score(y_test, test_predictions))

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(best_pipeline, MODEL_PATH)

    # Reload the saved pipeline and verify that its predictions are identical.
    reloaded_pipeline = joblib.load(MODEL_PATH)
    reloaded_predictions = reloaded_pipeline.predict(X_test)
    reload_verified = bool(np.allclose(test_predictions, reloaded_predictions))
    if not reload_verified:
        raise RuntimeError("Reloaded model predictions do not match the trained model.")

    prediction_report = pd.DataFrame(
        {
            "date": test_data["date"].dt.strftime("%Y-%m-%d"),
            "city": test_data["city"],
            "actual_temperature_max": y_test.to_numpy(),
            "predicted_temperature_max": reloaded_predictions,
            "absolute_error": np.abs(y_test.to_numpy() - reloaded_predictions),
        }
    )
    prediction_report.to_csv(PREDICTIONS_PATH, index=False)

    results = {
        "project": "Project 2 - scikit-learn ML Pipeline",
        "task": "Predict a day's maximum temperature using the previous day's weather",
        "target": TARGET,
        "features": MODEL_FEATURES,
        "lag_features": LAG_FEATURES,
        "total_rows_after_lag_creation": int(len(data)),
        "training_rows": int(len(X_train)),
        "held_out_test_rows": int(len(X_test)),
        "held_out_period_starts": str(cutoff_date.date()),
        "cross_validation": "3-fold date-grouped expanding TimeSeriesSplit",
        "scoring_for_search": "negative mean absolute error",
        "best_cross_validation_mae": float(-search.best_score_),
        "best_parameters": search.best_params_,
        "held_out_test_mae": mae,
        "held_out_test_rmse": rmse,
        "held_out_test_r2": r2,
        "saved_model": str(MODEL_PATH.relative_to(BASE_DIR)),
        "reload_prediction_check": reload_verified,
    }
    METRICS_PATH.write_text(json.dumps(results, indent=4), encoding="utf-8")

    print("\n========== BEST MODEL ==========")
    print(f"Best parameters: {search.best_params_}")
    print(f"Best cross-validation MAE: {-search.best_score_:.3f} °C")
    print("\n========== HELD-OUT TEST RESULTS ==========")
    print(f"MAE:  {mae:.3f} °C")
    print(f"RMSE: {rmse:.3f} °C")
    print(f"R²:   {r2:.3f}")
    print("\n========== MODEL SAVE / RELOAD ==========")
    print(f"Saved model: {MODEL_PATH}")
    print(f"Reload verification: {'PASSED' if reload_verified else 'FAILED'}")
    print(f"Evaluation report: {METRICS_PATH}")
    print(f"Test predictions: {PREDICTIONS_PATH}")
    return results


if __name__ == "__main__":
    train_and_evaluate()
