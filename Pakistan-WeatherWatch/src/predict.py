"""Load the saved Project 2 pipeline and demonstrate a next-day estimate."""
from pathlib import Path

import joblib

from src.train_model import DATA_PATH, MODEL_PATH, MODEL_FEATURES, load_dataset


def predict_example() -> float:
    if not MODEL_PATH.exists():
        raise FileNotFoundError("Model not found. Run: python -m src.train_model")
    if not DATA_PATH.exists():
        raise FileNotFoundError("Project 1 cleaned CSV not found. Run Project 1 first.")

    data = load_dataset()
    # This row's features contain the previous day's observations for its city.
    sample = data[MODEL_FEATURES].iloc[[-1]]
    model = joblib.load(MODEL_PATH)
    prediction = float(model.predict(sample)[0])
    city = data.iloc[-1]["city"]
    target_date = data.iloc[-1]["date"].date()

    print("Loaded saved model successfully.")
    print(f"City: {city}")
    print(f"Date being estimated: {target_date}")
    print(f"Estimated maximum temperature: {prediction:.2f} °C")
    return prediction


if __name__ == "__main__":
    predict_example()
