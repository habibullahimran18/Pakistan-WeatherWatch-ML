/**
 * POST /api/ml/predict — same-origin proxy to the Project 2 FastAPI service.
 *
 * The Python inference API (Pakistan-WeatherWatch/api/main.py, default
 * http://localhost:8005) owns all validation and inference; this route simply
 * forwards the JSON body and relays the response, so the browser never needs
 * to reach the Python port directly.
 */

import { NextRequest, NextResponse } from "next/server";

const ML_API_URL = (process.env.ML_API_URL ?? "http://localhost:8005").replace(/\/$/, "");

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  try {
    const response = await fetch(`${ML_API_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const payload = await response.json().catch(() => null);
    return NextResponse.json(payload ?? { error: "ML API returned an unreadable response." }, {
      status: response.status,
    });
  } catch (error) {
    const unavailable =
      error instanceof Error &&
      (error.name === "TypeError" || (error as NodeJS.ErrnoException).code === "ECONNREFUSED");
    console.error("[api/ml/predict]", error);
    return NextResponse.json(
      {
        error: unavailable
          ? "The ML prediction service is not reachable. Start it with: python -m uvicorn api.main:app --port 8005 (inside Pakistan-WeatherWatch)."
          : "Failed to reach the ML prediction service.",
      },
      { status: 503 }
    );
  }
}
