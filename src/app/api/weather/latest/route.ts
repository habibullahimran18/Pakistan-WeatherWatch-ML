/**
 * GET /api/weather/latest?city=<name> — the two most recent dataset
 * observations for one city. Used by the Weather Prediction section to
 * prefill a genuine backtest: the latest day becomes the prediction target
 * and the day before it supplies the previous-day features. Values come
 * straight from the cleaned dataset — never invented.
 */

import { NextRequest, NextResponse } from "next/server";
import { getDataset, DatasetUnavailableError } from "@/lib/weather/dataset";
import { CITY_NAMES } from "@/lib/weather/types";
import { jsonError, cacheHeaders } from "@/lib/weather/api";
import type { WeatherRecord } from "@/lib/weather/types";

function toDay(r: WeatherRecord | undefined) {
  if (!r) return null;
  return {
    date: r.date,
    temperature_max: r.temperatureMax,
    temperature_min: r.temperatureMin,
    temperature_mean: r.temperatureMean,
    precipitation: r.precipitation,
    rain: r.rain,
    wind_speed_max: r.windSpeedMax,
    wind_gusts_max: r.windGustsMax,
  };
}

export async function GET(request: NextRequest) {
  const city = request.nextUrl.searchParams.get("city") ?? "";
  if (!CITY_NAMES.includes(city)) {
    return jsonError(`Unknown city "${city}". Supported: ${CITY_NAMES.join(", ")}.`, 400);
  }

  try {
    const dataset = getDataset();
    const cityRecords = dataset.records.filter((r) => r.city === city).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (cityRecords.length < 2) {
      return jsonError(`Not enough records for ${city} to build a backtest sample.`, 404);
    }
    const target = cityRecords[cityRecords.length - 1];
    const previous = cityRecords[cityRecords.length - 2];

    return NextResponse.json(
      {
        city,
        target_day: {
          date: target.date,
          actual_temperature_max: target.temperatureMax,
        },
        previous_day: toDay(previous),
      },
      { headers: cacheHeaders }
    );
  } catch (error) {
    if (error instanceof DatasetUnavailableError) {
      return jsonError(error.message, 503);
    }
    console.error("[api/weather/latest]", error);
    return jsonError("Failed to load the latest observations.");
  }
}
