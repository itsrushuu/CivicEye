"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  LayoutDashboard,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { ApiError, getImageUrl, submitReport } from "@/lib/api";
import { NASHIK_PRESETS, type ReportSubmissionResponse } from "@/lib/types";

const LocationPickerMap = dynamic(() => import("./LocationPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="h-48 w-full rounded-xl bg-slate-100 animate-pulse flex items-center justify-center text-xs text-slate-500">
      Loading map...
    </div>
  ),
});

const QUICK_HINTS = [
  "Pothole",
  "Open Manhole",
  "Broken Light",
  "Debris",
  "Other",
] as const;

const DEFAULT_COORDS = {
  lat: NASHIK_PRESETS[0].lat,
  lng: NASHIK_PRESETS[0].lng,
};

function getSeverityBadgeClass(score: number): string {
  if (score >= 8) {
    return "bg-red-100 text-red-700 border-red-200";
  }
  if (score >= 4) {
    return "bg-amber-100 text-amber-800 border-amber-200";
  }
  return "bg-emerald-100 text-emerald-700 border-emerald-200";
}

export default function CitizenReportApp() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [latitude, setLatitude] = useState<number>(DEFAULT_COORDS.lat);
  const [longitude, setLongitude] = useState<number>(DEFAULT_COORDS.lng);
  const [address, setAddress] = useState<string>("Detecting street address...");
  const [gpsStatus, setGpsStatus] = useState<"detecting" | "live" | "manual">(
    "detecting"
  );
  const [showAdjustLocation, setShowAdjustLocation] = useState<boolean>(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedHint, setSelectedHint] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] =
    useState<ReportSubmissionResponse | null>(null);

  const resolveStreetAddress = useCallback(async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18`,
        {
          headers: { Accept: "application/json" },
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.display_name === "string" && data.display_name.trim()) {
          const shortParts = data.display_name
            .split(",")
            .slice(0, 3)
            .map((p: string) => p.trim())
            .filter(Boolean);
          setAddress(shortParts.join(", "));
          return;
        }
      }
    } catch {
      // Fallback below
    }
    setAddress(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
  }, []);

  const detectGps = useCallback(() => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("manual");
      setLatitude(DEFAULT_COORDS.lat);
      setLongitude(DEFAULT_COORDS.lng);
      setAddress("College Road, Nashik (Default)");
      return;
    }

    setGpsStatus("detecting");
    setAddress("Locking GPS coordinates...");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setLatitude(lat);
        setLongitude(lng);
        setGpsStatus("live");
        void resolveStreetAddress(lat, lng);
      },
      () => {
        setGpsStatus("manual");
        setLatitude(DEFAULT_COORDS.lat);
        setLongitude(DEFAULT_COORDS.lng);
        setAddress("College Road, Nashik (Fallback)");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }, [resolveStreetAddress]);

  useEffect(() => {
    detectGps();
  }, [detectGps]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRejectionReason(null);
    setSubmitError(null);
  };

  const clearSelectedPhoto = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setRejectionReason(null);
    setSubmitError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleManualCoords = (lat: number, lng: number, presetLabel?: string) => {
    setLatitude(lat);
    setLongitude(lng);
    setGpsStatus("manual");
    if (presetLabel) {
      setAddress(`${presetLabel}, Nashik, Maharashtra`);
    } else {
      void resolveStreetAddress(lat, lng);
    }
  };

  const handleSubmit = async () => {
    if (!selectedFile) return;

    setSubmitting(true);
    setRejectionReason(null);
    setSubmitError(null);

    try {
      const formData = new FormData();
      formData.append("image", selectedFile);
      formData.append("latitude", String(latitude));
      formData.append("longitude", String(longitude));
      if (address.trim()) {
        formData.append("address", address.trim());
      }

      const result = await submitReport(formData);
      setSubmittedResult(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setRejectionReason(err.detail);
      } else if (err instanceof Error) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to submit hazard report. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportAnother = () => {
    setSubmittedResult(null);
    setSelectedHint(null);
    clearSelectedPhoto();
  };

  const thumbnailSrc = useMemo(() => {
    if (submittedResult?.before_image_url) {
      return getImageUrl(submittedResult.before_image_url) || previewUrl;
    }
    return previewUrl;
  }, [submittedResult, previewUrl]);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-slate-950 text-white border-b border-slate-800 px-4 py-3 shadow-sm">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight leading-none">
                CivicEye
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                AI Citizen Hazard Reporter
              </p>
            </div>
          </div>

          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition shrink-0"
          >
            <LayoutDashboard className="h-3.5 w-3.5 text-sky-400" />
            <span>Command View</span>
          </Link>
        </div>

        {/* Live GPS Status Pill */}
        <div className="max-w-lg mx-auto mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 rounded-full bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs flex-1">
            {gpsStatus === "detecting" ? (
              <Loader2 className="h-3.5 w-3.5 text-sky-400 animate-spin shrink-0" />
            ) : (
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  gpsStatus === "live" ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
            )}
            <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span className="truncate text-slate-200 font-medium">{address}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowAdjustLocation((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 transition shrink-0"
          >
            <Navigation className="h-3 w-3" />
            <span>Adjust Location</span>
            {showAdjustLocation ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-5 space-y-4">
        {/* Adjust Location Drawer */}
        {showAdjustLocation && (
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Adjust Incident Location
                </h2>
                <p className="text-xs text-slate-500">
                  Drag the pin, tap the map, or pick a Nashik preset
                </p>
              </div>
              <button
                type="button"
                onClick={detectGps}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Re-lock GPS</span>
              </button>
            </div>

            <LocationPickerMap
              latitude={latitude}
              longitude={longitude}
              onChange={(lat, lng) => handleManualCoords(lat, lng)}
            />

            <div className="flex flex-wrap gap-1.5">
              {NASHIK_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    handleManualCoords(preset.lat, preset.lng, preset.label)
                  }
                  className="rounded-full border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">Latitude</span>
                <input
                  type="number"
                  step="0.0001"
                  value={latitude}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) handleManualCoords(val, longitude);
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-800"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">Longitude</span>
                <input
                  type="number"
                  step="0.0001"
                  value={longitude}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) handleManualCoords(latitude, val);
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-800"
                />
              </label>
            </div>
          </section>
        )}

        {/* Confirmation Card on Success */}
        {submittedResult ? (
          <section className="rounded-2xl bg-white border border-emerald-200 shadow-md overflow-hidden">
            <div className="bg-emerald-600 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                <span className="font-semibold text-sm">
                  Hazard Triaged &amp; Routed
                </span>
              </div>
              <span className="font-mono font-bold text-sm bg-white/20 px-2.5 py-0.5 rounded-full">
                {submittedResult.ticket_code}
              </span>
            </div>

            <div className="p-4 space-y-4">
              {/* Deduplication + Spam Badges */}
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Spam Check: Verified Authentic
                </span>

                {submittedResult.merged ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
                    <Layers className="h-3.5 w-3.5" />
                    Merged with existing cluster within 25m (
                    {submittedResult.report_count} reports)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 border border-sky-200 px-3 py-1 text-xs font-semibold text-sky-700">
                    <Sparkles className="h-3.5 w-3.5" />
                    New Ticket Created
                  </span>
                )}
              </div>

              {/* Thumbnail + Title */}
              <div className="flex gap-3 items-start">
                {thumbnailSrc && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbnailSrc}
                    alt={submittedResult.title}
                    className="h-24 w-24 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-base font-bold text-slate-900 leading-snug">
                    {submittedResult.title}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-3">
                    {submittedResult.description}
                  </p>
                </div>
              </div>

              {/* Category, Department, Severity */}
              <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs">
                <div>
                  <p className="text-slate-400 uppercase tracking-wider text-[10px] font-semibold">
                    Category
                  </p>
                  <p className="font-semibold text-slate-800 mt-0.5">
                    {submittedResult.category}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 uppercase tracking-wider text-[10px] font-semibold">
                    Routed Department
                  </p>
                  <p className="font-semibold text-sky-700 mt-0.5">
                    {submittedResult.department}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 uppercase tracking-wider text-[10px] font-semibold">
                    Severity Score
                  </p>
                  <span
                    className={`inline-flex items-center mt-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${getSeverityBadgeClass(
                      submittedResult.severity_score
                    )}`}
                  >
                    {submittedResult.severity_score} / 10
                  </span>
                </div>
                <div>
                  <p className="text-slate-400 uppercase tracking-wider text-[10px] font-semibold">
                    Status
                  </p>
                  <span className="inline-flex items-center mt-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-800">
                    {submittedResult.status}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleReportAnother}
                className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold py-3.5 text-sm transition shadow-sm"
              >
                Report Another Hazard
              </button>
            </div>
          </section>
        ) : (
          /* Main Capture Card */
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">
                Snap &amp; Report a Civic Hazard
              </h2>
              <p className="text-xs text-slate-500">
                Capture a clear photo of the road, utility, or sanitation issue.
                Gemini Vision classifies severity and routes it automatically.
              </p>
            </div>

            {/* HTTP 422 AI Rejection Banner */}
            {rejectionReason && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-red-800">
                      Photo Rejected by AI Verification
                    </p>
                    <p className="text-xs text-red-700 leading-relaxed">
                      {rejectionReason}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearSelectedPhoto();
                    fileInputRef.current?.click();
                  }}
                  className="w-full rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold py-2 transition"
                >
                  Try Another Photo
                </button>
              </div>
            )}

            {/* Generic Error Banner */}
            {submitError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Hidden Native Camera/Upload Input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />

            {/* One-tap Camera Trigger / Preview */}
            {previewUrl ? (
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Hazard preview"
                  className="w-full h-64 object-cover"
                />
                <button
                  type="button"
                  onClick={clearSelectedPhoto}
                  aria-label="Remove photo"
                  className="absolute top-3 right-3 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white p-2 backdrop-blur-sm transition"
                >
                  <X className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 hover:bg-white text-slate-900 px-3 py-1.5 text-xs font-semibold shadow-sm transition"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Retake</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/70 hover:bg-sky-50 active:scale-[0.99] transition p-8 flex flex-col items-center justify-center text-center gap-3"
              >
                <div className="h-16 w-16 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-md shadow-sky-600/20">
                  <Camera className="h-8 w-8" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900">
                    Tap to Capture or Upload Hazard Photo
                  </p>
                  <p className="text-xs text-slate-500 flex items-center justify-center gap-1">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Opens rear camera on mobile or file picker on desktop</span>
                  </p>
                </div>
              </button>
            )}

            {/* Quick-hint Chips */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Optional Quick Hint
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_HINTS.map((hint) => {
                  const active = selectedHint === hint;
                  return (
                    <button
                      key={hint}
                      type="button"
                      onClick={() => setSelectedHint(active ? null : hint)}
                      className={`rounded-full px-3 py-1 text-xs font-medium border transition ${
                        active
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {hint}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="button"
              disabled={!selectedFile || submitting}
              onClick={handleSubmit}
              className="w-full rounded-xl bg-sky-600 hover:bg-sky-500 disabled:bg-slate-300 disabled:text-slate-500 text-white font-bold py-4 px-4 text-sm shadow-md shadow-sky-600/20 disabled:shadow-none transition flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Gemini Vision verifying hazard...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Submit Report (AI Triage)</span>
                </>
              )}
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
