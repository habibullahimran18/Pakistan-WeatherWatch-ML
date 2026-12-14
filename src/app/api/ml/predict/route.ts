/**
 * POST /api/ml/predict — optional server-side proxy to the Project 2 FastAPI service.
 *
 * NOTE: the Weather Prediction section now calls the ML API directly from the
 * browser (NEXT_PUBLIC_API_BASE_URL); this route is kept for server-side use
 * and local development. Target URL resolution order:
 *   1. ML_API_URL (server-side env, e.g. http://localhost:8005)
 *   2. NEXT_PUBLIC_API_BASE_URL (shared with the browser)
 *   3. http://localhost:8005 (local dev default)
 */

import { NextRequest, NextResponse } from "next/server";

const ML_API_URL = (
  process.env.ML_API_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8005"
).replace(/\/$/, "");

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
    console.error("[api/ml/predict]", error);
    const reason = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      {
        error:
          `Failed to reach the ML prediction service at ${ML_API_URL} (${reason}). ` +
          `Start it locally with: python -m uvicorn api.main:app --port 8005 ` +
          `(inside Pakistan-WeatherWatch), or set ML_API_URL / NEXT_PUBLIC_API_BASE_URL.`,
      },
      { status: 503 }
    );
  }
}
