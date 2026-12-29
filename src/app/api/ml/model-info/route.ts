/**
 * GET /api/ml/model-info — optional server-side proxy to the Project 2 FastAPI service.
 * Exposes the trained model's feature contract and held-out performance so
 * the dashboard can show model metadata without hardcoding results.
 * (The Weather Prediction section calls the ML API directly via
 * NEXT_PUBLIC_API_BASE_URL; this proxy is kept for server-side use.)
 */

import { NextResponse } from "next/server";

const ML_API_URL = (
  process.env.ML_API_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8005"
).replace(/\/$/, "");

export async function GET() {
  try {
    const response = await fetch(`${ML_API_URL}/model-info`, { cache: "no-store" });
    const payload = await response.json().catch(() => null);
    return NextResponse.json(payload ?? { error: "ML API returned an unreadable response." }, {
      status: response.status,
    });
  } catch (error) {
    console.error("[api/ml/model-info]", error);
    const reason = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      {
        error: `Failed to reach the ML prediction service at ${ML_API_URL} (${reason}). ` +
          `Set ML_API_URL or NEXT_PUBLIC_API_BASE_URL to the deployed ML API URL.`,
      },
      { status: 503 }
    );
  }
}
