"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import type { MapFlyTarget, NearMeZone } from "@/components/CommandMap";
import {
  dispatchReport,
  fetchReports,
  getImageUrl,
  resolveReport,
} from "@/lib/api";
import { compressImageFile } from "@/lib/image";
import {
  DEPARTMENTS,
  type ProofOfFixAudit,
  type Report,
} from "@/lib/types";

const CommandMap = dynamic(() => import("@/components/CommandMap"), {
  ssr: false,
  loading: () => (
    <div className="h-full min-h-[380px] w-full bg-[#F8FAFC] text-[#94A3B8] flex items-center justify-center text-xs">
      Loading map...
    </div>
  ),
});

function getSeverityDotClass(score: number): string {
  if (score >= 8) return "bg-[#DC2626]";
  if (score >= 4) return "bg-[#D97706]";
  return "bg-[#059669]";
}

function getSeverityTagClass(score: number): string {
  if (score >= 8) return "bg-red-50 text-red-700";
  if (score >= 4) return "bg-amber-50 text-amber-700";
  return "bg-emerald-50 text-emerald-700";
}

function getStatusTagClass(status: Report["status"]): string {
  if (status === "RESOLVED") return "bg-emerald-50 text-emerald-700";
  if (status === "DISPATCHED") return "bg-amber-50 text-amber-700";
  return "bg-red-50 text-red-700";
}

export default function MunicipalDashboardPage() {
  const afterFileInputRef = useRef<HTMLInputElement | null>(null);

  const [reports, setReports] = useState<Report[]>([]);
  const [selectedDepartment, setSelectedDepartment] = useState<string>("ALL");
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchingGeo, setSearchingGeo] = useState<boolean>(false);
  const [nearMeZone, setNearMeZone] = useState<NearMeZone | null>(null);
  const [locatingNearMe, setLocatingNearMe] = useState<boolean>(false);
  const [flyTarget, setFlyTarget] = useState<MapFlyTarget | null>(null);
  const [fitTrigger, setFitTrigger] = useState<number>(0);
  const [pendingFitReset, setPendingFitReset] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");

  const [copiedCoords, setCopiedCoords] = useState<boolean>(false);
  const [dispatching, setDispatching] = useState<boolean>(false);
  const [afterFile, setAfterFile] = useState<File | null>(null);
  const [afterPreviewUrl, setAfterPreviewUrl] = useState<string | null>(null);
  const [auditing, setAuditing] = useState<boolean>(false);
  const [latestAudit, setLatestAudit] = useState<ProofOfFixAudit | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadReports = useCallback(
    async (isManual = false, zoneOverride?: NearMeZone | null) => {
      if (isManual) setRefreshing(true);
      const activeZone =
        zoneOverride !== undefined ? zoneOverride : nearMeZone;

      try {
        const data = await fetchReports(
          activeZone
            ? {
                lat: activeZone.lat,
                lng: activeZone.lng,
                radius_km: activeZone.radiusKm,
              }
            : undefined
        );
        setReports(data);
        setError(null);
        setLastSyncedAt(new Date().toLocaleTimeString());
        setSelectedReportId((prev) => {
          if (prev && data.some((r) => r.id === prev)) return prev;
          return data[0]?.id ?? null;
        });
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load municipal reports"
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [nearMeZone]
  );

  useEffect(() => {
    setMounted(true);
    void loadReports(false);
    const interval = setInterval(() => {
      void loadReports(false);
    }, 10000);
    return () => clearInterval(interval);
  }, [loadReports]);

  useEffect(() => {
    if (pendingFitReset && reports.length > 0) {
      setFitTrigger((n) => n + 1);
      setPendingFitReset(false);
    }
  }, [pendingFitReset, reports]);

  useEffect(() => {
    setAfterFile(null);
    setAfterPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setLatestAudit(null);
    setActionError(null);
    setCopiedCoords(false);
    if (afterFileInputRef.current) {
      afterFileInputRef.current.value = "";
    }
  }, [selectedReportId]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = reports.filter((r) => {
      if (selectedDepartment !== "ALL" && r.department !== selectedDepartment) {
        return false;
      }
      if (!q) return true;
      return (
        (r.address ?? "").toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.ticket_code.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });

    return [...base].sort((a, b) => {
      if (b.severity_score !== a.severity_score) {
        return b.severity_score - a.severity_score;
      }
      return (
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );
    });
  }, [reports, selectedDepartment, searchQuery]);

  const kpis = useMemo(() => {
    return {
      open: reports.filter((r) => r.status === "OPEN").length,
      dispatched: reports.filter((r) => r.status === "DISPATCHED").length,
      resolved: reports.filter((r) => r.status === "RESOLVED").length,
    };
  }, [reports]);

  const selectedReport = useMemo(() => {
    return (
      filteredReports.find((r) => r.id === selectedReportId) ??
      filteredReports[0] ??
      null
    );
  }, [filteredReports, selectedReportId]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    setSearchingGeo(true);
    setError(null);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
          q
        )}`,
        { headers: { Accept: "application/json" } }
      );
      if (!res.ok) {
        throw new Error("Location lookup failed");
      }
      const results = (await res.json()) as Array<{
        lat: string;
        lon: string;
      }>;
      if (results.length > 0) {
        const lat = parseFloat(results[0].lat);
        const lng = parseFloat(results[0].lon);
        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          setFlyTarget({ lat, lng, zoom: 15, nonce: Date.now() });
          return;
        }
      }
      // Fallback: if a matching ticket exists in queue, fly to it
      if (filteredReports.length > 0) {
        const first = filteredReports[0];
        setFlyTarget({
          lat: first.latitude,
          lng: first.longitude,
          zoom: 15,
          nonce: Date.now(),
        });
      }
    } catch {
      setError("Unable to geocode that location right now.");
    } finally {
      setSearchingGeo(false);
    }
  };

  const handleToggleNearMe = () => {
    if (nearMeZone) {
      setNearMeZone(null);
      setPendingFitReset(true);
      void loadReports(true, null);
      return;
    }

    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setError("Browser geolocation is unavailable.");
      return;
    }

    setLocatingNearMe(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const zone: NearMeZone = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          radiusKm: 5,
        };
        setNearMeZone(zone);
        setFlyTarget({
          lat: zone.lat,
          lng: zone.lng,
          zoom: 13,
          nonce: Date.now(),
        });
        void loadReports(true, zone);
        setLocatingNearMe(false);
      },
      () => {
        setLocatingNearMe(false);
        setError("Location permission denied. Unable to filter Near Me.");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleClearFilters = () => {
    setSearchQuery("");
    setFlyTarget(null);
    setError(null);
    if (nearMeZone) {
      setNearMeZone(null);
      setPendingFitReset(true);
      void loadReports(true, null);
    } else {
      setFitTrigger((n) => n + 1);
    }
  };

  const handleCopyCoordinates = async () => {
    if (!selectedReport) return;
    const coordText = `${selectedReport.latitude.toFixed(6)}, ${selectedReport.longitude.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(coordText);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDispatch = async () => {
    if (!selectedReport) return;
    setDispatching(true);
    setActionError(null);
    try {
      const updated = await dispatchReport(selectedReport.id);
      setReports((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r))
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to dispatch crew"
      );
    } finally {
      setDispatching(false);
    }
  };

  const handleAfterFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (afterPreviewUrl) URL.revokeObjectURL(afterPreviewUrl);
    setAfterFile(file);
    setAfterPreviewUrl(URL.createObjectURL(file));
    setLatestAudit(null);
    setActionError(null);
  };

  const handleRunAudit = async () => {
    if (!selectedReport || !afterFile) return;
    setAuditing(true);
    setActionError(null);
    try {
      const compressedAfterFile = await compressImageFile(afterFile, 1200, 0.75);
      const res = await resolveReport(selectedReport.id, compressedAfterFile);
      setLatestAudit(res.audit);
      setReports((prev) =>
        prev.map((r) => (r.id === res.report.id ? res.report : r))
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Failed to run Gemini Proof-of-Fix Audit"
      );
    } finally {
      setAuditing(false);
    }
  };

  const hasActiveFilter = Boolean(
    searchQuery.trim() || nearMeZone || flyTarget
  );
  const beforeImgUrl = getImageUrl(selectedReport?.before_image_url);
  const afterImgUrl =
    afterPreviewUrl || getImageUrl(selectedReport?.after_image_url);
  const googleMapsUrl = selectedReport
    ? `https://www.google.com/maps/dir/?api=1&destination=${selectedReport.latitude},${selectedReport.longitude}`
    : "#";

  return (
    <div className="min-h-screen lg:h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Compact Operations Header */}
      <header className="h-14 border-b border-slate-200 bg-white px-4 flex items-center justify-between gap-3 shrink-0">
        {/* Left: Wordmark + Subtle Label */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <h1 className="text-sm font-semibold tracking-tight text-[#0F172A]">
            CivicEye
          </h1>
          <span className="hidden sm:inline text-slate-300">/</span>
          <span className="hidden sm:inline text-xs font-medium text-[#94A3B8]">
            Municipal Ops
          </span>
          {mounted && lastSyncedAt && (
            <span className="hidden 2xl:inline-block text-[11px] text-[#94A3B8] tabular-nums ml-1.5">
              Synced {lastSyncedAt}
            </span>
          )}
        </div>

        {/* Center: Inline Tabular KPI Metrics */}
        <div className="hidden xl:flex items-center gap-5 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" />
            <span className="text-[#475569]">Active</span>
            <span className="font-semibold tabular-nums text-[#0F172A]">
              {kpis.open}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
            <span className="text-[#475569]">Dispatched</span>
            <span className="font-semibold tabular-nums text-[#0F172A]">
              {kpis.dispatched}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
            <span className="text-[#475569]">Resolved</span>
            <span className="font-semibold tabular-nums text-[#0F172A]">
              {kpis.resolved}
            </span>
          </div>
        </div>

        {/* Right: Search Bar, Clear, Near Me, Department Filter, Refresh, Citizen App */}
        <div className="flex items-center gap-2 min-w-0">
          <form
            onSubmit={handleSearchSubmit}
            className="relative flex items-center"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search area, road, or ticket..."
              aria-label="Search area, road, or ticket"
              className="h-8 w-44 sm:w-56 rounded-lg border border-slate-200 bg-white pl-2.5 pr-7 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-slate-400"
            />
            <button
              type="submit"
              disabled={searchingGeo}
              aria-label="Locate area on map"
              title="Search map location (Enter)"
              className="absolute right-1.5 h-5 w-5 flex items-center justify-center text-[#94A3B8] hover:text-[#0F172A] transition-colors duration-150"
            >
              {searchingGeo ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
            </button>
          </form>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="h-8 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors duration-150 active:scale-[0.99] shrink-0"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleNearMe}
            disabled={locatingNearMe}
            title="Filter tickets within 5 km of your location"
            className={`h-8 inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 active:scale-[0.99] shrink-0 ${
              nearMeZone
                ? "bg-[#0F172A] text-white border-[#0F172A]"
                : "bg-white text-[#475569] border-slate-200 hover:bg-slate-50 hover:text-[#0F172A]"
            }`}
          >
            {locatingNearMe ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
            <span>Near Me</span>
          </button>

          <select
            value={selectedDepartment}
            onChange={(e) => setSelectedDepartment(e.target.value)}
            aria-label="Filter by Department"
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-[#0F172A] focus:outline-none focus:border-slate-400 shrink-0"
          >
            <option value="ALL">All Departments ({reports.length})</option>
            {DEPARTMENTS.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadReports(true)}
            disabled={refreshing}
            aria-label="Refresh work orders"
            title="Refresh"
            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#475569] hover:text-[#0F172A] flex items-center justify-center transition-colors duration-150 active:scale-[0.99] disabled:opacity-50 shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
          </button>

          <Link
            href="/"
            className="h-8 hidden md:inline-flex items-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 text-xs font-medium text-[#0F172A] transition-colors duration-150 shrink-0"
          >
            Citizen App
          </Link>
        </div>
      </header>

      {error && (
        <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-700 hover:text-red-900"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Clean 3-Pane Split */}
      <main className="flex-1 flex flex-col lg:flex-row lg:h-[calc(100vh-3.5rem)] min-h-0 bg-white">
        {/* Left Pane — Work Order Queue */}
        <section className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col min-h-0 max-h-80 lg:max-h-none bg-white">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold tracking-tight text-[#0F172A]">
                Work Orders
              </h2>
              {nearMeZone && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-[#475569]">
                  5 km
                </span>
              )}
            </div>
            <span className="text-[11px] font-medium tabular-nums text-[#94A3B8]">
              {filteredReports.length}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading...</span>
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-xs text-[#94A3B8]">
                  No reports match the current filter.
                </p>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="text-xs font-medium text-[#0F172A] underline"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              filteredReports.map((report) => {
                const isSelected = selectedReport?.id === report.id;
                return (
                  <button
                    key={report.id}
                    type="button"
                    onClick={() => setSelectedReportId(report.id)}
                    className={`w-full text-left px-4 py-3 border-l-2 transition-colors duration-150 space-y-1.5 ${
                      isSelected
                        ? "bg-slate-50 border-l-[#0F172A]"
                        : "bg-white hover:bg-slate-50/70 border-l-transparent"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                          {report.ticket_code}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${getStatusTagClass(
                            report.status
                          )}`}
                        >
                          {report.status}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${getSeverityDotClass(
                            report.severity_score
                          )}`}
                        />
                        <span className="text-[11px] font-medium tabular-nums text-[#475569]">
                          {report.severity_score}/10
                        </span>
                      </div>
                    </div>

                    <p className="text-xs font-medium text-[#0F172A] line-clamp-1">
                      {report.title}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                      <span className="truncate">{report.department}</span>
                      <span className="shrink-0 tabular-nums">
                        {report.report_count}{" "}
                        {report.report_count === 1 ? "report" : "reports"}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Center Pane — Clean Map */}
        <section className="flex-1 min-h-[380px] relative bg-[#F8FAFC]">
          {mounted ? (
            <CommandMap
              reports={filteredReports}
              selectedReportId={selectedReport?.id ?? null}
              onSelectReport={(id) => setSelectedReportId(id)}
              flyTarget={flyTarget}
              fitTrigger={fitTrigger}
              nearMeZone={nearMeZone}
            />
          ) : (
            <div className="h-full min-h-[380px] w-full bg-[#F8FAFC] text-[#94A3B8] flex items-center justify-center text-xs">
              Loading map...
            </div>
          )}
        </section>

        {/* Right Pane — Inspector & Proof-of-Fix */}
        <section className="w-full lg:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col min-h-0 bg-white">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between shrink-0">
            <h2 className="text-xs font-semibold tracking-tight text-[#0F172A]">
              Inspector
            </h2>
            {selectedReport && (
              <span className="font-mono text-xs font-semibold tabular-nums text-[#475569]">
                {selectedReport.ticket_code}
              </span>
            )}
          </div>

          {!selectedReport ? (
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#94A3B8]">
              Select a work order to inspect.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Title & Status */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${getStatusTagClass(
                      selectedReport.status
                    )}`}
                  >
                    {selectedReport.status}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-medium tabular-nums ${getSeverityTagClass(
                      selectedReport.severity_score
                    )}`}
                  >
                    Severity {selectedReport.severity_score}/10
                  </span>
                  <span className="text-[11px] text-[#94A3B8]">
                    {selectedReport.category}
                  </span>
                </div>

                <h3 className="text-sm font-semibold tracking-tight text-[#0F172A] leading-snug">
                  {selectedReport.title}
                </h3>
                <p className="text-xs text-[#475569] leading-relaxed">
                  {selectedReport.description || "No description provided."}
                </p>
              </div>

              {/* Before Photo */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[#94A3B8]">
                  Before Photo
                </p>
                {beforeImgUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={beforeImgUrl}
                    alt={`Before photo for ${selectedReport.ticket_code}`}
                    className="w-full h-44 object-cover rounded-lg border border-slate-200 bg-slate-50"
                  />
                ) : (
                  <div className="h-32 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-[#94A3B8]">
                    No photo available
                  </div>
                )}
              </div>

              {/* Structured Metadata Rows */}
              <div className="border-t border-b border-slate-200 divide-y divide-slate-100 text-xs">
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-[#94A3B8] shrink-0">Department</span>
                  <span className="font-medium text-[#0F172A] text-right">
                    {selectedReport.department}
                  </span>
                </div>
                <div className="py-2 flex items-start justify-between gap-4">
                  <span className="text-[#94A3B8] shrink-0">Address</span>
                  <span className="text-[#475569] text-right leading-relaxed">
                    {selectedReport.address || "Unavailable"}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-3">
                  <span className="text-[#94A3B8] shrink-0">Coordinates</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] tabular-nums text-[#475569] truncate">
                      {selectedReport.latitude.toFixed(6)},{" "}
                      {selectedReport.longitude.toFixed(6)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCoordinates()}
                      aria-label="Copy coordinates"
                      title={copiedCoords ? "Copied" : "Copy coordinates"}
                      className="h-6 w-6 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[#475569] hover:text-[#0F172A] flex items-center justify-center transition-colors duration-150 shrink-0"
                    >
                      {copiedCoords ? (
                        <Check className="h-3 w-3 text-[#059669]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-[#94A3B8] shrink-0">Reports</span>
                  <span className="font-medium tabular-nums text-[#0F172A]">
                    {selectedReport.report_count}
                  </span>
                </div>
              </div>

              {actionError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#DC2626]" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Dispatch Crew + Open in Google Maps */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={
                    dispatching ||
                    selectedReport.status === "DISPATCHED" ||
                    selectedReport.status === "RESOLVED"
                  }
                  onClick={handleDispatch}
                  className="rounded-lg bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-slate-100 disabled:text-slate-400 text-white text-xs font-semibold py-2.5 px-3 transition-colors duration-150 active:scale-[0.99] flex items-center justify-center gap-1.5"
                >
                  {dispatching ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Dispatching...</span>
                    </>
                  ) : selectedReport.status === "DISPATCHED" ? (
                    <span>Crew Dispatched</span>
                  ) : selectedReport.status === "RESOLVED" ? (
                    <span>Resolved</span>
                  ) : (
                    <span>Dispatch Crew</span>
                  )}
                </button>

                <a
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-medium py-2.5 px-3 transition-colors duration-150 active:scale-[0.99] flex items-center justify-center gap-1.5"
                >
                  <span>Open in Google Maps</span>
                  <ExternalLink className="h-3 w-3 text-[#475569] shrink-0" />
                </a>
              </div>

              {/* Side-by-Side Proof-of-Fix Section */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold tracking-tight text-[#0F172A]">
                    Proof-of-Fix
                  </h4>
                  <span className="text-[11px] text-[#94A3B8]">
                    Gemini Vision Audit
                  </span>
                </div>

                {/* Side-by-Side Before / After Comparison */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="block text-[10px] font-medium text-[#94A3B8]">
                      Before
                    </span>
                    {beforeImgUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={beforeImgUrl}
                        alt="Before"
                        className="w-full h-24 object-cover rounded-lg border border-slate-200 bg-white"
                      />
                    ) : (
                      <div className="h-24 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-[11px] text-[#94A3B8]">
                        None
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[10px] font-medium text-[#94A3B8]">
                      After
                    </span>
                    {afterImgUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={afterImgUrl}
                        alt="After"
                        className="w-full h-24 object-cover rounded-lg border border-slate-200 bg-white"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => afterFileInputRef.current?.click()}
                        className="w-full h-24 rounded-lg border border-dashed border-slate-300 bg-white hover:bg-slate-50 flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-[#475569] transition-colors duration-150"
                      >
                        <Upload className="h-3.5 w-3.5 text-[#94A3B8]" />
                        <span>Upload photo</span>
                      </button>
                    )}
                  </div>
                </div>

                <input
                  ref={afterFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAfterFileChange}
                  className="hidden"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => afterFileInputRef.current?.click()}
                    className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors duration-150 active:scale-[0.99]"
                  >
                    {afterFile ? "Replace" : "Choose After Photo"}
                  </button>

                  <button
                    type="button"
                    disabled={!afterFile || auditing}
                    onClick={handleRunAudit}
                    className="flex-1 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold py-2 px-3 transition-colors duration-150 active:scale-[0.99] flex items-center justify-center gap-1.5"
                  >
                    {auditing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Auditing...</span>
                      </>
                    ) : (
                      <span>Run Gemini Audit</span>
                    )}
                  </button>
                </div>

                {latestAudit ? (
                  <div
                    className={`rounded-lg border p-3 space-y-1 text-xs ${
                      latestAudit.is_fixed
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                        : "bg-red-50 border-red-200 text-red-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {latestAudit.is_fixed ? "Verified Fixed" : "Not Fixed"}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums font-medium">
                        {Math.round(latestAudit.confidence * 100)}% confidence
                      </span>
                    </div>
                    <p className="leading-relaxed">{latestAudit.audit_note}</p>
                  </div>
                ) : (
                  selectedReport.audit_note && (
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-[#475569] space-y-1">
                      <p className="text-[10px] font-medium text-[#94A3B8]">
                        Audit Note
                      </p>
                      <p className="leading-relaxed">
                        {selectedReport.audit_note}
                      </p>
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
