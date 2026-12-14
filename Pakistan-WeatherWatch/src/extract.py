import requests
import json
import os

from datetime import datetime, date, timedelta
from pathlib import Path
from dotenv import load_dotenv


# ---------- ENVIRONMENT CONFIGURATION ----------

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")

URL = os.getenv("WEATHER_API_URL", "").strip()

if not URL:
    raise ValueError("WEATHER_API_URL is missing in .env")


# ---------- API CONFIGURATION ----------

START_DATE = "2024-01-01"
END_DATE = "2025-12-31"

CITIES = {
    "Lahore": {
        "latitude": 31.5204,
        "longitude": 74.3587
    },
    "Karachi": {
        "latitude": 24.8607,
        "longitude": 67.0011
    },
    "Islamabad": {
        "latitude": 33.6844,
        "longitude": 73.0479
    },
    "Peshawar": {
        "latitude": 34.0151,
        "longitude": 71.5249
    },
    "Quetta": {
        "latitude": 30.1798,
        "longitude": 66.9750
    }
}

DAILY_VARIABLES = [
    "temperature_2m_max",
    "temperature_2m_min",
    "temperature_2m_mean",
    "precipitation_sum",
    "rain_sum",
    "wind_speed_10m_max",
    "wind_gusts_10m_max"
]

OUTPUT_PATH = BASE_DIR / "data" / "raw" / "weather_raw.json"


# ---------- FETCH WEATHER DATA ----------

def fetch_weather(city, coordinates):

    print(f"Extracting weather data for {city}...")

    params = {
        "latitude": coordinates["latitude"],
        "longitude": coordinates["longitude"],
        "start_date": START_DATE,
        "end_date": END_DATE,
        "daily": ",".join(DAILY_VARIABLES),
        "timezone": "Asia/Karachi",
        "temperature_unit": "celsius",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm"
    }

    response = requests.get(
        URL,
        params=params,
        timeout=120
    )

    response.raise_for_status()

    data = response.json()

    if "daily" not in data:
        raise ValueError(f"No daily weather data for {city}")

    daily = data["daily"]

    start = date.fromisoformat(START_DATE)
    end = date.fromisoformat(END_DATE)

    expected_records = (end - start).days + 1

    expected_dates = [
        (start + timedelta(days=i)).isoformat()
        for i in range(expected_records)
    ]

    if daily.get("time") != expected_dates:
        raise ValueError(f"Incomplete dates for {city}")

    for variable in DAILY_VARIABLES:

        if len(daily.get(variable, [])) != expected_records:
            raise ValueError(
                f"Incomplete {variable} data for {city}"
            )

    print(f"{city}: {expected_records} records extracted.")

    return data


# ---------- EXTRACT ALL FIVE CITIES ----------

def extract_all():

    print("\n---------- WEATHER DATA EXTRACTION ----------")

    print("API Provider: Open-Meteo")
    print("API URL loaded from .env successfully.")
    print("API Key: Not required")
    print(f"Start Date: {START_DATE}")
    print(f"End Date: {END_DATE}\n")

    weather_data = {}
    total_records = 0

    for city, coordinates in CITIES.items():

        weather_data[city] = fetch_weather(
            city,
            coordinates
        )

        total_records += len(
            weather_data[city]["daily"]["time"]
        )

    raw_data = {
        "source": "Open-Meteo",
        "extracted_at": datetime.now().isoformat(),
        "start_date": START_DATE,
        "end_date": END_DATE,
        "cities": weather_data
    }

    OUTPUT_PATH.parent.mkdir(
        parents=True,
        exist_ok=True
    )

    temp_path = OUTPUT_PATH.with_suffix(".tmp")

    with open(temp_path, "w", encoding="utf-8") as file:

        json.dump(raw_data, file, indent=4)

    temp_path.replace(OUTPUT_PATH)

    print("\n---------- EXTRACTION COMPLETED ----------")

    print(f"Cities extracted: {len(weather_data)}")
    print(f"Total records extracted: {total_records}")
    print(f"Raw data saved to: {OUTPUT_PATH}")

    return True


# ---------- MAIN PROGRAM ----------

if __name__ == "__main__":

    try:

        extract_all()

    except requests.RequestException as error:

        print(f"\nAPI request failed: {error}")
        print("Original dataset remains unchanged.")

        raise SystemExit(1)

    except ValueError as error:

        print(f"\nData error: {error}")
        print("Original dataset remains unchanged.")

        raise SystemExit(1)