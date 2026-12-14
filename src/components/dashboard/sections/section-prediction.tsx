"use client";

/**
 * WEATHER PREDICTION — Project 2 ML integration.
 *
 * Calls the FastAPI inference service DIRECTLY from the browser using
 * NEXT_PUBLIC_API_BASE_URL (default: the hosted ML API on Vercel). The API
 * loads the saved Random Forest pipeline; the form collects the previous
 * day's weather plus the target date — exactly the 11 features the trained
 * pipeline expects. Nothing is retrained here.
 *
 * Local development: put NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8005 in
 * .env.local and start the API with `python -m uvicorn api.main:app --port 8005`
 * inside Pakistan-WeatherWatch. (The same-origin proxies /api/ml/* still exist
 * for server-side use, but the browser no longer depends on them.)
 */

import { useMemo, useState } from "react";
import {
  BrainCircuit,
  CalendarDays,
  CloudRain,
  FlaskConical,
  Info,
  Loader2,
  MapPin,
  Sparkles,
  Thermometer,
  TriangleAlert,
  Wind,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  EmptyState,
  ErrorState,
  SectionBody,
  SectionHeader,
  StatTile,
} from "@/components/dashboard/ui-bits";
import { CITY_NAMES } from "@/lib/weather/types";
import { cityColor, fmtDate } from "@/lib/weather/format";
import { cn } from "@/lib/utils";

// ---------- types ----------

interface ModelPerformance {
  cv_mae_c: number | null;
  test_mae_c: number | null;
  test_rmse_c: number | null;
  test_r2: number | null;
  best_parameters: { model__max_depth?: number; model__n_estimators?: number } | null;
}

interface PredictionResult {
  city: string;
  target_date: string;
  previous_day_date: string;
  predicted_temperature_max_c: number;
  model_performance: ModelPerformance;
  notes: string[];
  disclaimer: string;
}

interface BacktestSample {
  city: string;
  target_day: { date: string; actual_temperature_max: number | null };
  previous_day: {
    date: string;
    temperature_max: number | null;
    temperature_min: number | null;
    temperature_mean: number | null;
    precipitation: number | null;
    rain: number | null;
    wind_speed_max: number | null;
    wind_gusts_max: number | null;
  } | null;
}

type FormState = {
  city: string;
  targetDate: string;
  temperatureMax: string;
  temperatureMin: string;
  temperatureMean: string;
  precipitation: string;
  rain: string;
  windSpeedMax: string;
  windGustsMax: string;
};

// Base URL of the Project 2 FastAPI inference service. NEXT_PUBLIC_ vars are
// inlined at build time, so changing it on Vercel requires a redeploy.
const ML_API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "https://pakistan-weatherwatch-api.vercel.app"
).replace(/\/+$/, "");

const EMPTY_FORM: FormState = {
  city: "Lahore",
  targetDate: "",
  temperatureMax: "",
  temperatureMin: "",
  temperatureMean: "",
  precipitation: "",
  rain: "",
  windSpeedMax: "",
  windGustsMax: "",
};

// ---------- input field ----------

function NumberField({
  label,
  unit,
  icon: Icon,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  unit: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | undefined }>;
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
}) {
  const numeric = Number(value);
  const invalid = value !== "" && (Number.isNaN(numeric) || numeric < min || numeric > max);
  return (
    <div>
      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5 text-fog" aria-hidden />
        {label}
      </label>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          step="0.1"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`${min}–${max}`}
          aria-label={`${label} (${unit})`}
          aria-invalid={invalid}
          className={cn(
            "h-9 border-border/80 bg-panel-2/50 pr-12 text-sm tabular",
            invalid && "border-destructive/60 focus-visible:ring-destructive/30"
          )}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] text-muted-foreground">
          {unit}
        </span>
      </div>
      {invalid ? (
        <p className="mt-1 text-[11px] text-destructive">
          Enter a value between {min} and {max} {unit}.
        </p>
      ) : null}
    </div>
  );
}

// ---------- section ----------

export default function SectionPrediction() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [prefilling, setPrefilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [actualMax, setActualMax] = useState<number | null>(null);

  const set = (key: keyof FormState) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const cityAccent = useMemo(() => cityColor(form.city), [form.city]);

  const formValid = useMemo(() => {
    const required: (keyof FormState)[] = [
      "targetDate",
      "temperatureMax",
      "temperatureMin",
      "temperatureMean",
      "precipitation",
      "rain",
      "windSpeedMax",
      "windGustsMax",
    ];
    if (required.some((k) => String(form[k]).trim() === "")) return false;
    const n = (k: keyof FormState) => Number(form[k]);
    return (
      !Number.isNaN(n("temperatureMax")) &&
      !Number.isNaN(n("temperatureMin")) &&
      n("precipitation") >= 0 &&
      n("rain") >= 0 &&
      n("windSpeedMax") >= 0 &&
      n("windGustsMax") >= 0
    );
  }, [form]);

  const minMaxViolation =
    form.temperatureMax !== "" &&
    form.temperatureMin !== "" &&
    Number(form.temperatureMin) > Number(form.temperatureMax);

  async function handlePrefill() {
    setClientError(null);
    setPrefilling(true);
    try {
      const res = await fetch(`/api/weather/latest?city=${encodeURIComponent(form.city)}`);
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error ?? "Could not load dataset values.");
      }
      const sample: BacktestSample = await res.json();
      const prev = sample.previous_day;
      const clean = (v: number | null) => (v === null ? "" : String(Number(v.toFixed(1))));
      setForm((f) => ({
        ...f,
        city: sample.city,
        targetDate: sample.target_day.date,
        temperatureMax: clean(prev?.temperature_max),
        temperatureMin: clean(prev?.temperature_min),
        temperatureMean: clean(prev?.temperature_mean),
        precipitation: clean(prev?.precipitation),
        rain: clean(prev?.rain),
        windSpeedMax: clean(prev?.wind_speed_max),
        windGustsMax: clean(prev?.wind_gusts_max),
      }));
      setActualMax(sample.target_day.actual_temperature_max);
    } catch (e) {
      setClientError(e instanceof Error ? e.message : "Prefill failed.");
    } finally {
      setPrefilling(false);
    }
  }

  async function handlePredict() {
    setClientError(null);
    setError(null);

    const n = (k: keyof FormState) => Number(form[k]);
    if (n("temperatureMin") > n("temperatureMax")) {
      setClientError("Previous-day minimum temperature cannot exceed the maximum.");
      return;
    }

    setLoading(true);
    try {
      // Browser -> ML API directly (CORS is enabled on the FastAPI service).
      let res: Response;
      try {
        res = await fetch(`${ML_API_BASE}/predict`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            city: form.city,
            target_date: form.targetDate,
            previous_day_temperature_max: n("temperatureMax"),
            previous_day_temperature_min: n("temperatureMin"),
            previous_day_temperature_mean: n("temperatureMean"),
            previous_day_precipitation: n("precipitation"),
            previous_day_rain: n("rain"),
            previous_day_wind_speed_max: n("windSpeedMax"),
            previous_day_wind_gusts_max: n("windGustsMax"),
          }),
        });
      } catch (networkError) {
        // Real network-level failure (DNS, refused, CORS block, offline…)
        const reason =
          networkError instanceof Error ? networkError.message : "request failed";
        throw new Error(
          `Network error — could not reach the ML API at ${ML_API_BASE}/predict. ` +
          `Reason: ${reason}. Check that the ML API is deployed and that ` +
          `NEXT_PUBLIC_API_BASE_URL points to its base URL.`
        );
      }
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        // Relay the API's actual HTTP error (FastAPI validation detail, 503, …)
        const detail = Array.isArray(payload?.detail)
          ? payload.detail.map((d: { msg?: string }) => d.msg).join("; ")
          : typeof payload?.detail === "string"
            ? payload.detail
            : payload?.error;
        throw new Error(
          detail
            ? `ML API error (HTTP ${res.status}): ${detail}`
            : `ML API returned HTTP ${res.status} with no error detail.`
        );
      }
      setResult(payload as PredictionResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Prediction failed.");
    } finally {
      setLoading(false);
    }
  }

  const performance = result?.model_performance;
  const bestParams = performance?.best_parameters;

  return (
    <SectionBody>
      <SectionHeader
        title="Weather Prediction"
        subtitle="Estimate a day's maximum temperature from the previous day's weather using the trained Random Forest pipeline — the same model you trained in Project 2, served over a FastAPI API."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet/25 bg-violet/10 px-2.5 py-1 text-[11px] font-medium text-lav">
            <BrainCircuit className="h-3 w-3" aria-hidden />
            Random Forest · scikit-learn
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[400px_1fr]">
        {/* ---------- input form ---------- */}
        <section
          aria-label="Prediction inputs"
          className="rounded-xl border border-border/80 bg-card p-6"
        >
          <div className="mb-5 flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet/25 bg-violet/10">
              <FlaskConical className="h-4 w-4 text-lav" aria-hidden />
            </span>
            <h2 className="text-sm font-semibold text-foreground">Model inputs</h2>
          </div>

          {/* city */}
          <div className="mb-4">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 text-fog" aria-hidden />
              City
            </label>
            <Select value={form.city} onValueChange={(v) => setForm((f) => ({ ...f, city: v }))}>
              <SelectTrigger
                className="h-9 w-full border-border/80 bg-panel-2/50 text-sm"
                aria-label="City for prediction"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: cityAccent }}
                    aria-hidden
                  />
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent className="border-border bg-popover">
                {CITY_NAMES.map((city) => (
                  <SelectItem key={city} value={city} className="text-sm">
                    {city}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* target date */}
          <div className="mb-4">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5 text-fog" aria-hidden />
              Day to predict (calendar features)
            </label>
            <Input
              type="date"
              value={form.targetDate}
              onChange={(e) => set("targetDate")(e.target.value)}
              aria-label="Day to predict"
              className="h-9 border-border/80 bg-panel-2/50 text-sm tabular"
            />
          </div>

          {/* previous-day features */}
          <p className="mb-3 mt-5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Previous-day weather
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <NumberField
              label="Max temperature" unit="°C" icon={Thermometer}
              value={form.temperatureMax} onChange={set("temperatureMax")} min={-50} max={60}
            />
            <NumberField
              label="Min temperature" unit="°C" icon={Thermometer}
              value={form.temperatureMin} onChange={set("temperatureMin")} min={-50} max={60}
            />
            <NumberField
              label="Mean temperature" unit="°C" icon={Thermometer}
              value={form.temperatureMean} onChange={set("temperatureMean")} min={-50} max={60}
            />
            <NumberField
              label="Precipitation" unit="mm" icon={CloudRain}
              value={form.precipitation} onChange={set("precipitation")} min={0} max={500}
            />
            <NumberField
              label="Rain" unit="mm" icon={CloudRain}
              value={form.rain} onChange={set("rain")} min={0} max={500}
            />
            <NumberField
              label="Max wind speed" unit="km/h" icon={Wind}
              value={form.windSpeedMax} onChange={set("windSpeedMax")} min={0} max={80}
            />
            <NumberField
              label="Max wind gusts" unit="km/h" icon={Wind}
              value={form.windGustsMax} onChange={set("windGustsMax")} min={0} max={120}
            />
          </div>

          {minMaxViolation ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              Previous-day minimum temperature cannot exceed the maximum — the model was
              trained on physically valid records only.
            </div>
          ) : null}

          {clientError ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {clientError}
            </div>
          ) : null}

          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              onClick={handlePredict}
              disabled={loading || !formValid || minMaxViolation}
              className="h-9 flex-1 gap-2 bg-primary text-[13px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden />
              )}
              {loading ? "Predicting…" : "Predict temperature"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handlePrefill}
              disabled={prefilling}
              className="h-9 gap-2 border-border/80 bg-panel-2/40 text-[13px] text-secondary-foreground hover:bg-panel-2 hover:text-foreground"
              title="Fill the form with the latest dataset observation for this city (a genuine backtest sample)"
            >
              {prefilling ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <CalendarDays className="h-4 w-4" aria-hidden />
              )}
              Prefill from dataset
            </Button>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            &quot;Prefill from dataset&quot; loads the latest dataset day for the selected
            city: its previous day supplies the model inputs, so you can compare the
            prediction against the recorded actual maximum temperature.
          </p>
        </section>

        {/* ---------- result ---------- */}
        <section aria-label="Prediction result" aria-live="polite">
          {error ? (
            <ErrorState title="Prediction unavailable" message={error} onRetry={handlePredict} />
          ) : result ? (
            <div className="flex h-full flex-col gap-6">
              {/* headline */}
              <div className="relative overflow-hidden rounded-xl border border-border/80 bg-card p-6">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet/[0.25] to-transparent"
                />
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: cityColor(result.city) }}
                        aria-hidden
                      />
                      {result.city} · predicted maximum temperature
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span
                        className="tabular text-[44px] font-bold leading-none tracking-tight"
                        style={{ color: cityColor(result.city) }}
                      >
                        {result.predicted_temperature_max_c.toFixed(1)}
                      </span>
                      <span className="text-lg font-medium text-muted-foreground">°C</span>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      For {fmtDate(result.target_date)} · inputs from{" "}
                      {fmtDate(result.previous_day_date)}
                    </div>
                  </div>
                  {actualMax !== null && result.target_date === form.targetDate ? (
                    <div className="rounded-lg border border-border/60 bg-panel-2/60 px-4 py-3 text-center">
                      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        Actual (dataset)
                      </div>
                      <div className="tabular mt-1 text-xl font-semibold text-foreground">
                        {actualMax.toFixed(1)} °C
                      </div>
                      <div
                        className={cn(
                          "mt-0.5 text-[11px] font-semibold tabular",
                          Math.abs(result.predicted_temperature_max_c - actualMax) <= 1.15
                            ? "text-aqua"
                            : "text-sand"
                        )}
                      >
                        Δ {result.predicted_temperature_max_c - actualMax >= 0 ? "+" : ""}
                        {(result.predicted_temperature_max_c - actualMax).toFixed(1)} °C vs actual
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex items-start gap-2 rounded-lg border border-sand/25 bg-sand/[0.08] px-3 py-2.5 text-[11px] leading-relaxed text-sand">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  {result.disclaimer}
                </div>

                {result.notes.map((note) => (
                  <div
                    key={note}
                    className="mt-2 flex items-start gap-2 rounded-lg border border-sand/25 bg-sand/[0.08] px-3 py-2.5 text-[11px] leading-relaxed text-sand"
                  >
                    <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    {note}
                  </div>
                ))}
              </div>

              {/* model performance — straight from reports/ml_evaluation.json */}
              <div className="rounded-xl border border-border/80 bg-card p-6">
                <h3 className="mb-4 text-sm font-semibold text-foreground">
                  Held-out model performance
                </h3>
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <StatTile
                    label="Test MAE"
                    value={performance?.test_mae_c != null ? performance.test_mae_c.toFixed(2) : "—"}
                    unit="°C"
                    hint="Average absolute error"
                  />
                  <StatTile
                    label="Test RMSE"
                    value={performance?.test_rmse_c != null ? performance.test_rmse_c.toFixed(2) : "—"}
                    unit="°C"
                    hint="Root mean squared error"
                  />
                  <StatTile
                    label="Test R²"
                    value={performance?.test_r2 != null ? performance.test_r2.toFixed(3) : "—"}
                    hint="Variance explained"
                  />
                  <StatTile
                    label="CV MAE"
                    value={performance?.cv_mae_c != null ? performance.cv_mae_c.toFixed(2) : "—"}
                    unit="°C"
                    hint="Cross-validation"
                  />
                </div>
                {bestParams ? (
                  <p className="mt-4 text-[11px] text-muted-foreground">
                    Best parameters: n_estimators={bestParams.model__n_estimators}, max_depth=
                    {bestParams.model__max_depth ?? "None"} · chronological train/test split with
                    date-grouped TimeSeriesSplit
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center rounded-xl border border-border/80 bg-card">
              <EmptyState
                icon={BrainCircuit}
                title="No prediction yet"
                description="Pick a city and a day, provide the previous day's weather (or use “Prefill from dataset” for real recorded values), then press Predict temperature."
              />
            </div>
          )}
        </section>
      </div>
    </SectionBody>
  );
}
