"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertCircle,
  Camera,
  Check,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import { ApiError, getImageUrl, submitReport } from "@/lib/api";
import { compressImageFile } from "@/lib/image";
import { NASHIK_PRESETS, type ReportSubmissionResponse } from "@/lib/types";

const LocationPickerMap = dynamic(() => import("./LocationPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="h-44 w-full rounded-xl bg-slate-100 flex items-center justify-center text-xs text-[#94A3B8]">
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

function getSeverityTagClass(score: number): string {
  if (score >= 8) return "bg-red-50 text-red-700";
  if (score >= 4) return "bg-amber-50 text-amber-700";
  return "bg-emerald-50 text-emerald-700";
}

export default function CitizenReportApp() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [latitude, setLatitude] = useState<number>(DEFAULT_COORDS.lat);
  const [longitude, setLongitude] = useState<number>(DEFAULT_COORDS.lng);
  const [address, setAddress] = useState<string>("Detecting street address...");
  const [gpsStatus, setGpsStatus] = useState<"detecting" | "live" | "manual">(
    "detecting"
  );
  const [mounted, setMounted] = useState<boolean>(false);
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
      setAddress("College Road, Nashik");
      return;
    }

    setGpsStatus("detecting");
    setAddress("Locating GPS...");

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
        setAddress("College Road, Nashik");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }, [resolveStreetAddress]);

  useEffect(() => {
    setMounted(true);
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
      const compressedFile = await compressImageFile(selectedFile, 1200, 0.75);
      const formData = new FormData();
      formData.append("image", compressedFile);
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
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col items-center">
      <div className="w-full max-w-md mx-auto min-h-screen bg-white sm:my-6 sm:min-h-[calc(100vh-3rem)] sm:rounded-2xl sm:border sm:border-slate-200 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 px-5 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
          <span className="text-[15px] font-semibold tracking-tight text-[#0F172A]">
            CivicEye
          </span>
          <Link
            href="/dashboard"
            className="text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors duration-150"
          >
            Command View
          </Link>
        </header>

        {/* Compact Location Strip */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-[#F8FAFC] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                gpsStatus === "live"
                  ? "bg-[#059669]"
                  : gpsStatus === "manual"
                  ? "bg-[#D97706]"
                  : "bg-slate-400"
              }`}
            />
            <span className="text-xs text-[#475569] truncate">{address}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowAdjustLocation((prev) => !prev)}
            className="text-xs font-medium text-[#0F172A] hover:text-[#475569] transition-colors duration-150 shrink-0"
          >
            {showAdjustLocation ? "Done" : "Edit"}
          </button>
        </div>

        {/* Main Content */}
        <main className="flex-1 p-5 space-y-5 overflow-y-auto">
          {/* Manual Location Drawer */}
          {mounted && showAdjustLocation && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xs font-semibold tracking-tight text-[#0F172A]">
                    Adjust Location
                  </h2>
                  <p className="text-[11px] text-[#94A3B8]">
                    Drag the pin, tap the map, or choose a preset
                  </p>
                </div>
                <button
                  type="button"
                  onClick={detectGps}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-[#475569] transition-colors duration-150 active:scale-[0.99]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Use GPS</span>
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
                    className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-[#475569] transition-colors duration-150 active:scale-[0.99]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-[#94A3B8]">
                    Latitude
                  </span>
                  <input
                    type="number"
                    step="0.0001"
                    value={latitude}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) handleManualCoords(val, longitude);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F172A] focus:outline-none focus:border-slate-400"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-[#94A3B8]">
                    Longitude
                  </span>
                  <input
                    type="number"
                    step="0.0001"
                    value={longitude}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) handleManualCoords(latitude, val);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F172A] focus:outline-none focus:border-slate-400"
                  />
                </label>
              </div>
            </section>
          )}

          {/* Confirmation Digital Receipt */}
          {submittedResult ? (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-[#F8FAFC]">
                <div className="flex items-center gap-2">
                  <span className="h-5 w-5 rounded-full bg-emerald-50 text-[#059669] flex items-center justify-center">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold tracking-tight text-[#0F172A]">
                    Report Recorded
                  </span>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                  {submittedResult.ticket_code}
                </span>
              </div>

              {/* Cluster / New Ticket Notice Bar */}
              <div
                className={`px-4 py-2 border-b border-slate-200 text-xs flex items-center justify-between ${
                  submittedResult.merged
                    ? "bg-amber-50 text-amber-700"
                    : "bg-white text-[#475569]"
                }`}
              >
                <span className="font-medium tabular-nums">
                  {submittedResult.merged
                    ? `Merged with existing cluster within 25m (${submittedResult.report_count} reports)`
                    : "New Ticket Created"}
                </span>
                <span className="text-[11px] font-medium text-[#059669]">
                  Verified Authentic
                </span>
              </div>

              <div className="p-4 space-y-4">
                <div className="flex gap-3 items-start">
                  {thumbnailSrc && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbnailSrc}
                      alt={submittedResult.title}
                      className="h-20 w-20 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="text-sm font-semibold tracking-tight text-[#0F172A] leading-snug">
                      {submittedResult.title}
                    </h2>
                    <p className="text-xs text-[#475569] line-clamp-3 leading-relaxed">
                      {submittedResult.description}
                    </p>
                  </div>
                </div>

                {/* Two-Column Receipt Key-Value Grid */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <p className="text-[11px] font-medium text-[#94A3B8]">
                      Category
                    </p>
                    <p className="font-medium text-[#0F172A] mt-0.5">
                      {submittedResult.category}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#94A3B8]">
                      Department
                    </p>
                    <p className="font-medium text-[#0F172A] mt-0.5">
                      {submittedResult.department}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#94A3B8]">
                      Severity
                    </p>
                    <span
                      className={`inline-block mt-1 rounded px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getSeverityTagClass(
                        submittedResult.severity_score
                      )}`}
                    >
                      {submittedResult.severity_score}/10
                    </span>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#94A3B8]">
                      Status
                    </p>
                    <p className="font-medium text-[#0F172A] mt-1">
                      {submittedResult.status}
                    </p>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleReportAnother}
                    className="w-full rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold py-3 transition-colors duration-150 active:scale-[0.99]"
                  >
                    Report Another Hazard
                  </button>
                </div>
              </div>
            </section>
          ) : (
            /* Capture & Submission Form */
            <div className="space-y-5">
              <div className="space-y-1">
                <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                  Report a civic hazard
                </h1>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Capture a photo of a road, drainage, electrical, or sanitation
                  issue for automated municipal routing.
                </p>
              </div>

              {/* HTTP 422 AI Rejection Banner */}
              {rejectionReason && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-red-700">
                        Photo rejected during verification
                      </p>
                      <p className="text-xs text-red-700/90 leading-relaxed">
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
                    className="w-full rounded-lg border border-red-200 bg-white hover:bg-red-50/50 text-red-700 text-xs font-semibold py-2 transition-colors duration-150 active:scale-[0.99]"
                  >
                    Try Another Photo
                  </button>
                </div>
              )}

              {/* Generic Submission Error */}
              {submitError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* Native Camera / Upload Input */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileChange}
                className="hidden"
              />

              {/* Camera / Upload Viewfinder Zone */}
              {previewUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrl}
                    alt="Selected hazard preview"
                    className="w-full h-64 object-cover block"
                  />
                  <button
                    type="button"
                    onClick={clearSelectedPhoto}
                    aria-label="Remove photo"
                    className="absolute top-2.5 right-2.5 h-7 w-7 rounded-lg bg-white border border-slate-200 text-[#0F172A] hover:bg-slate-50 flex items-center justify-center transition-colors duration-150"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute bottom-2.5 right-2.5 rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50 transition-colors duration-150 active:scale-[0.99]"
                  >
                    Retake
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100/70 transition-colors duration-150 active:scale-[0.99] py-12 px-6 flex flex-col items-center justify-center gap-2.5 text-center"
                >
                  <div className="h-10 w-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-[#0F172A]">
                    <Camera className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#0F172A]">
                      Tap to capture hazard
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">
                      Camera or photo library
                    </p>
                  </div>
                </button>
              )}

              {/* Quick Category Chips */}
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-[#94A3B8]">
                  Category hint (optional)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_HINTS.map((hint) => {
                    const active = selectedHint === hint;
                    return (
                      <button
                        key={hint}
                        type="button"
                        onClick={() => setSelectedHint(active ? null : hint)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors duration-150 active:scale-[0.99] ${
                          active
                            ? "bg-[#0F172A] text-white border-[#0F172A]"
                            : "bg-white text-[#475569] border-slate-200 hover:border-slate-300 hover:text-[#0F172A]"
                        }`}
                      >
                        {hint}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Primary Submit Button */}
              <button
                type="button"
                disabled={!selectedFile || submitting}
                onClick={handleSubmit}
                className="w-full rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold py-3.5 px-4 transition-colors duration-150 active:scale-[0.99] flex items-center justify-center gap-2"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying image...</span>
                  </>
                ) : (
                  <span>Submit Report</span>
                )}
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
