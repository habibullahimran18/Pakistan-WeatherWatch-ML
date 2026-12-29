/**
 * GET /api/ml/model-info — same-origin proxy to the Project 2 FastAPI service.
 * Exposes the trained model's feature contract and held-out performance so
 * the dashboard can show model metadata without hardcoding results.
 */

import { NextResponse } from "next/server";

const ML_API_URL = (process.env.ML_API_URL ?? "http://localhost:8005").replace(/\/$/, "");

export async function GET() {
  try {
    const response = await fetch(`${ML_API_URL}/model-info`, { cache: "no-store" });
    const payload = await response.json().catch(() => null);
    return NextResponse.json(payload ?? { error: "ML API returned an unreadable response." }, {
      status: response.status,
    });
  } catch (error) {
    console.error("[api/ml/model-info]", error);
    return NextResponse.json(
      { error: "The ML prediction service is not reachable (it may not be running)." },
      { status: 503 }
    );
  }
}
