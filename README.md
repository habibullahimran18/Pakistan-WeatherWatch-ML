<div align="center">

<img src="public/logo.svg" alt="Pakistan WeatherWatch" width="72" />

# Pakistan WeatherWatch

**Historical Weather Intelligence Dashboard — Five Major Cities of Pakistan**

Premium analytics and data-visualization platform built for a university AI / Data Engineering demo.
Next.js 16 frontend consuming the output of a Python ETL pipeline over the Open-Meteo Historical Weather API.

[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6)](https://www.typescriptlang.org)
[![Python](https://img.shields.io/badge/Python-ETL-3776AB)](https://www.python.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

</div>

---

## Overview

Pakistan WeatherWatch turns raw historical weather observations into an interactive intelligence dashboard.
It monitors **Lahore, Karachi, Islamabad, Peshawar and Quetta** across **Jan 1, 2024 → Dec 31, 2025**, with
**3,655 daily records** and **7 weather parameters** — every KPI, chart and table is computed live from the
cleaned dataset (no hardcoded results, no mock data).

> Historical analytics, not forecasting — the app answers *what happened*, seasonality, extremes and
> cross-city comparison questions, not *what will happen*.

## Dashboard Sections

| Section | What it shows |
|---|---|
| **Overview** | Headline KPIs, monitored-cities map, monthly temperature trend, city comparison |
| **City Intelligence** | Per-city deep dive: averages, extremes, precipitation profile, seasonal rhythm |
| **Temperature Analysis** | Min / mean / max trends, warmest & coldest days, distribution insights |
| **Precipitation Analysis** | Rainfall totals, wet days, monthly patterns, dry spells |
| **Wind Analysis** | Speed trends, gust extremes, calm vs windy regimes |
| **Seasonal Analysis** | Meteorological-season comparison and monthly heatmap |
| **Data Explorer** | Searchable, filterable, paginated record table with CSV export |
| **Data Quality & About** | ETL pipeline walkthrough, coverage, completeness and integrity metrics |

## Dataset

- **Source:** [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api) (free, no API key)
- **Cities:** Lahore · Karachi · Islamabad · Peshawar · Quetta
- **Period:** 2024-01-01 → 2025-12-31 (731 daily observations per city)
- **Parameters:** temperature (min / mean / max), precipitation, wind speed / gusts — 7 variables
- **Integrity:** correct date parsing, no zero-filling of missing values, deduplication

## Architecture

```
Open-Meteo Historical API
        │
        ▼
┌─────────────────────────────┐      ┌──────────────────────────────┐
│  Python ETL Pipeline        │      │  Next.js 16 Dashboard        │
│  (Pakistan-WeatherWatch/)   │      │  (App Router, TypeScript)    │
│                             │      │                              │
│  extract.py ─► raw JSON     │      │  API routes ──► CSV reader   │
│  transform.py ─► clean CSV  ├─────►│  (data/processed/            │
│  load.py ─► SQLite DB       │ CSV  │   weather_clean.csv)         │
│  eda.py ─► reports & charts │      │  Recharts visualizations     │
└─────────────────────────────┘      └──────────────┬───────────────┘
        │                                           │
        ▼                                           ▼
┌─────────────────────────────┐      ┌──────────────────────────────┐
│  Project 2: ML Pipeline     │      │  FastAPI ML Inference API    │
│  train_model.py             │      │  (Pakistan-WeatherWatch/api) │
│   └─ Random Forest pipeline │─────►│  POST /predict               │
│       saved as .joblib      │model │  GET  /model-info · /health  │
│  predict.py (CLI demo)      │      │  Pydantic-validated inputs   │
└─────────────────────────────┘      └──────────────────────────────┘
```

The dashboard reads the **cleaned CSV produced by the ETL** as its production data source —
the two halves are fully decoupled. The ML model is trained offline on the same CSV and
served through a small FastAPI service; the dashboard's **Weather Prediction** section calls
it through a same-origin Next.js proxy route (`/api/ml/predict`).

## Tech Stack

**Dashboard** — Next.js 16 (App Router) · TypeScript 5 · Tailwind CSS 4 · shadcn/ui · Recharts · Zustand · Prisma (SQLite) · Lucide icons

**Pipeline & ML** — Python 3 · requests · pandas · matplotlib (EDA) · scikit-learn 1.8 · joblib · FastAPI · Uvicorn

## Getting Started

### 1. Run the Python ETL pipeline (optional — cleaned CSV is committed)

```bash
cd Pakistan-WeatherWatch
pip install -r requirements.txt
python -m src.main        # extract → transform → load → EDA → train ML model
```

Stage-by-stage alternatives: `python -m src.extract`, `python -m src.transform`,
`python -m src.load`, `python -m src.eda`, `python -m src.train_model`.

### 2. Start the ML prediction API (Project 2)

```bash
cd Pakistan-WeatherWatch
python -m uvicorn api.main:app --reload --port 8005
```

Interactive docs: <http://localhost:8005/docs>

### 3. Run the dashboard

```bash
bun install          # or: npm install
bun run dev          # or: npm run dev
```

Open the app and explore the ten sections from the sidebar.

### 4. Use the Weather Prediction section (ML)

1. Open **Weather Prediction** in the sidebar (Analysis group).
2. Choose a city and the day you want to predict.
3. Enter the previous day's weather — or press **Prefill from dataset** to load the
   latest recorded observation (a genuine backtest: prediction vs actual).
4. Press **Predict temperature** → the trained Random Forest estimates the day's
   maximum temperature in °C, together with the model's held-out performance
   (MAE / RMSE / R²) and a clear disclaimer that this is an ML estimate, not a forecast.

## Running on Windows (PowerShell)

Open two PowerShell windows — one for the Python API, one for the dashboard.

**Window 1 — Python (ETL/ML environment + FastAPI):**

```powershell
cd path\to\pakistanweather\Pakistan-WeatherWatch

python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# (one-time) train the model — skip if models\weather_next_day_temperature_pipeline.joblib exists
python -m src.train_model

# start the ML prediction API on port 8005
python -m uvicorn api.main:app --reload --port 8005
```

**Window 2 — dashboard:**

```powershell
cd path\to\pakistanweather

# one-time setup
npm install

# (optional, only if you want a non-default API URL) create .env.local with:
#   ML_API_URL=http://localhost:8005

npm run dev
```

Then open <http://localhost:3000> → sidebar → **Weather Prediction**.
If `npm run dev` complains about `tee` on older PowerShell versions, run
`npx next dev -p 3000` instead.

## Environment Variables

| Variable | Where | Default | Purpose |
|---|---|---|---|
| `WEATHER_API_URL` | `Pakistan-WeatherWatch/.env` | — | Open-Meteo archive endpoint used by `extract.py` |
| `DATABASE_URL` | project root `.env` | `file:./db/custom.db` | Prisma/SQLite (dashboard storage; analytics read the CSV) |
| `ML_API_URL` | project root `.env` | `http://localhost:8005` | Server-side URL of the FastAPI ML service |

## Project Structure

```
├── Pakistan-WeatherWatch/     # Python ETL + EDA + ML (Projects 1 & 2)
│   ├── src/                   #   extract · transform · load · eda · validator
│   │                          #   train_model.py · predict.py · main.py
│   ├── api/                   #   FastAPI inference service (serves the .joblib model)
│   ├── models/                #   weather_next_day_temperature_pipeline.joblib
│   ├── data/                  #   raw JSON → processed CSV → SQLite DB
│   └── reports/               #   EDA charts, ml_evaluation.json, test predictions
├── data/processed/            # weather_clean.csv — the dashboard's production source
├── src/                       # Next.js app: pages, sections, charts, hooks, lib
│   ├── app/                   #   App Router root + API routes (incl. /api/ml/* proxy)
│   ├── components/dashboard/  #   header, sidebar, section components
│   ├── components/charts/     #   shared Recharts chart kit
│   └── lib/weather/           #   dataset loading, aggregation, formatting
├── prisma/                    # schema (SQLite)
└── public/                    # logo & static assets
```

## Design

- Violet / lavender / off-white palette with a 4-level surface system and a sticky sidebar
- Fixed city identity colors used consistently across every chart and page
- Metric-family color ramps (temperature warm, precipitation violet, wind neutral)
- Fully responsive: sidebar collapses to a mobile drawer; 44px touch targets
- Loading, error and empty states for every async view

## Data & Attribution

Weather data provided by [Open-Meteo](https://open-meteo.com) (CC-BY 4.0).
This is a university demonstration project — not an official meteorological service.

## License

Released under the [MIT License](LICENSE).
