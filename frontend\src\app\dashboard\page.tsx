"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Filter,
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Wrench,
} from "lucide-react";
import {
  dispatchReport,
  fetchReports,
  getImageUrl,
  resolveReport,
} from "@/lib/api";
import {
  DEPARTMENTS,
  type ProofOfFixAudit,
  type Report,
} from "@/lib/types";

const CommandMap = dynamic(() => import("@/components/CommandMap"), {
  ssr: false,
  loading: () => (
    <div className="h-full min-h-[420px] w-full rounded-xl bg-slate-900/50 border border-slate-200 text-slate-400 flex items-center justify-center text-sm glass animate-pulse">
      Initializing GIS Command Map…
    </div>
  ),
});

function severityBadge(score: number): string {
  if (score >= 8) return "bg-red-500/15 text-red-700 border-red-300";
  if (score >= 4) return "bg-amber-500/15 text-amber-800 border-amber-300";
  return "bg-emerald-500/15 text-emerald-700 border-emerald-300";
}

function statusBadge(status: Report["status"]): string {
  if (status === "RESOLVED") {
    return "bg-emerald-100 text-emerald-800 border-emerald-200";
  }
  if (status === "DISPATCHED") {
    return "bg-sky-100 text-sky-800 border-sky-200";
  }
  return "bg-rose-100 text-rose-800 border-rose-200";
}

export default function MunicipalDashboardPage() {
  const afterFileInputRef = useRef<HTMLInputElement | null>(null);

  const [reports, setReports] = useState<Report[]>([]);
  const [selectedDepartment, setSelectedDepartment] = useState<string>("ALL");
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [pollingActive, setPollingActive] = useState<boolean>(true);

  const [dispatching, setDispatching] = useState<boolean>(false);
  const [afterFile, setAfterFile] = useState<File | null>(null);
  const [afterPreviewUrl, setAfterPreviewUrl] = useState<string | null>(null);
  const [auditing, setAuditing] = useState<boolean>(false);
  const [latestAudit, setLatestAudit] = useState<ProofOfFixAudit | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadReports = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const data = await fetchReports();
      setReports(data);
      setError(null);
      setLastSyncedAt(new Date().toLocaleTimeString());
      setSelectedReportId((prev) => {
        if (prev && data.some((r) => r.id === prev)) return prev;
        return data[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load municipal reports"
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadReports(false);
    if (!pollingActive) return;
    const interval = setInterval(() => {
      void loadReports(false);
    }, 10000);
    return () => clearInterval(interval);
  }, [loadReports, pollingActive]);

  // Pause polling when tab is hidden to save resources
  useEffect(() => {
    const onVisibilityChange = () => {
      setPollingActive(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  // Reset inspection upload state when switching selected ticket
  useEffect(() => {
    setAfterFile(null);
    setAfterPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setLatestAudit(null);
    setActionError(null);
    if (afterFileInputRef.current) {
      afterFileInputRef.current.value = "";
    }
  }, [selectedReportId]);

  const filteredReports = useMemo(() => {
    const base =
      selectedDepartment === "ALL"
        ? reports
        : reports.filter((r) => r.department === selectedDepartment);
    return [...base].sort((a, b) => {
      if (b.severity_score !== a.severity_score) {
        return b.severity_score - a.severity_score;
      }
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [reports, selectedDepartment]);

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
      reports.find((r) => r.id === selectedReportId) ??
      filteredReports[0] ??
      null
    );
  }, [filteredReports, reports, selectedReportId]);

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
    if (!file.type.startsWith("image/")) {
      setActionError("Please select a valid image file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setActionError("Image must be smaller than 10 MB.");
      return;
    }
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
      const res = await resolveReport(selectedReport.id, afterFile);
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

  const beforeImgUrl = getImageUrl(selectedReport?.before_image_url);
  const afterImgUrl =
    afterPreviewUrl || getImageUrl(selectedReport?.after_image_url);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Dark Municipal Command Header + KPI Bar */}
      <header className="bg-slate-950 text-white border-b border-slate-800 px-5 py-3.5 shadow-xl sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow-lg shadow-sky-500/30 animate-float">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-gradient">
                  CivicEye Command Center
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  <Radio className="h-3 w-3 animate-pulse" />
                  Live Sync
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Municipal Hazard Triage, GIS Routing & Proof-of-Fix Auditing
                {lastSyncedAt ? ` • Last sync ${lastSyncedAt}` : ""}
              </p>
            </div>
          </div>

          {/* KPI Counters */}
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 flex items-center gap-2.5 card-lift hover:border-sky-500/50 transition">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  Active (Open)
                </p>
                <p className="text-base font-bold leading-tight text-white">
                  {kpis.open}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 flex items-center gap-2.5 card-lift hover:border-sky-500/50 transition">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  Dispatched
                </p>
                <p className="text-base font-bold leading-tight text-white">
                  {kpis.dispatched}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 flex items-center gap-2.5 card-lift hover:border-sky-500/50 transition">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  Resolved
                </p>
                <p className="text-base font-bold leading-tight text-white">
                  {kpis.resolved}
                </p>
              </div>
            </div>
          </div>

          {/* Controls: Department Filter, Refresh, Citizen App Link */}
          <div className="flex items-center gap-2">
            <div className="relative flex items-center">
              <Filter className="h-3.5 w-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <select
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                aria-label="Filter by Department"
                className="rounded-xl bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus-ring focus:ring-sky-500 transition"
              >
                <option value="ALL">All Departments ({reports.length})</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void loadReports(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-100 transition card-lift disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 px-3 py-2 text-xs font-bold text-white transition card-lift shadow-lg shadow-sky-500/30"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Citizen App</span>
            </Link>
          </div>
        </div>
      </header>

      {error && (
        <div className="max-w-[1600px] w-full mx-auto px-5 pt-3">
          <div
            className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700 flex items-center gap-2 animate-slide-in-right"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Three-Column Command Layout */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[calc(100vh-160px)]">
        {/* Left Panel — Active Work Orders Queue */}
        <section
          className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden max-h-[calc(100vh-160px)] animate-slide-up"
          style={animationStyle(0.1)}
        >
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Active Work Orders Queue
            </h2>
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">
              {filteredReports.length}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Loading work orders…</span>
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No hazard reports match this filter.
              </div>
            ) : (
              <>
                {filteredReports.map((report, idx) => {
                  const isSelected = selectedReport?.id === report.id;
                  return (
                    <button
                      key={report.id}
                      type="button"
                      onClick={() => setSelectedReportId(report.id)}
                      className={`w-full text-left p-3.5 transition-all duration-200 space-y-2 border-l-4 ${
                        isSelected
                          ? "bg-sky-50/80 border-l-sky-600"
                          : "bg-white hover:bg-slate-50 border-l-transparent hover:shadow-md hover:shadow-slate-100"
                      }`}
                      style={animationStyle(0.15 + idx * 0.05)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {report.ticket_code}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${severityBadge(
                              report.severity_score
                            )}`}
                          >
                            Sev {report.severity_score}/10
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadge(
                              report.status
                            )}`}
                          >
                            {report.status}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">
                        {report.title}
                      </p>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate font-medium text-sky-700">
                          {report.department}
                        </span>
                        <span className="shrink-0 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {report.report_count}{" "}
                          {report.report_count === 1 ? "report" : "reports"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </section>

        {/* Center Panel — Interactive Leaflet.js Map */}
        <section
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 flex flex-col min-h-[480px] max-h-[calc(100vh-160px)] animate-slide-up"
          style={animationStyle(0.2)}
        >
          <CommandMap
            reports={filteredReports}
            selectedReportId={selectedReport?.id ?? null}
            onSelectReport={(id) => setSelectedReportId(id)}
          />
        </section>

        {/* Right Panel — Incident Inspection & Proof-of-Fix */}
        <section
          className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden max-h-[calc(100vh-160px)] animate-slide-up"
          style={animationStyle(0.3)}
        >
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Incident Inspection & Proof-of-Fix
            </h2>
            {selectedReport && (
              <span className="font-mono text-xs font-bold text-slate-700">
                {selectedReport.ticket_code}
              </span>
            )}
          </div>

          {!selectedReport ? (
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-400">
              Select a ticket from the queue or map to inspect details.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Header + Badges */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadge(
                      selectedReport.status
                    )}`}
                  >
                    {selectedReport.status}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${severityBadge(
                      selectedReport.severity_score
                    )}`}
                  >
                    Severity {selectedReport.severity_score}/10
                  </span>
                  <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    {selectedReport.category}
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 leading-snug">
                  {selectedReport.title}
                </h3>
                <p className="text-xs font-semibold text-sky-700">
                  Routed to: {selectedReport.department}
                </p>
              </div>

              {/* Before Photo */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Reported Hazard (“Before” Photo)
                </p>
                {beforeImgUrl ? (
                  <img
                    src={beforeImgUrl}
                    alt={`Before photo for ${selectedReport.ticket_code}`}
                    className="w-full h-48 object-cover rounded-xl border border-slate-200 bg-slate-900 shadow-sm"
                  />
                ) : (
                  <div className="h-36 rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200">
                    No before photo available
                  </div>
                )}
              </div>

              {/* AI Description & Address */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5 text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    AI Formal Description
                  </p>
                  <p className="text-slate-700 mt-0.5 leading-relaxed">
                    {selectedReport.description || "No description provided."}
                  </p>
                </div>

                <div className="border-t border-slate-200 pt-2 space-y-1">
                  <div className="flex items-start gap-1.5 text-slate-700">
                    <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      {selectedReport.address || "Address unavailable"}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-500 pl-5">
                    GPS: {selectedReport.latitude.toFixed(6)},{" "}
                    {selectedReport.longitude.toFixed(6)}
                  </p>
                </div>
              </div>

              {actionError && (
                <div
                  className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700 flex items-start gap-2 animate-slide-in-right"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Dispatch Crew Action */}
              <button
                type="button"
                disabled={
                  dispatching ||
                  selectedReport.status === "DISPATCHED" ||
                  selectedReport.status === "RESOLVED"
                }
                onClick={handleDispatch}
                className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white font-semibold py-2.5 px-4 text-xs transition card-lift flex items-center justify-center gap-2"
              >
                {dispatching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Dispatching Crew…</span>
                  </>
                ) : selectedReport.status === "DISPATCHED" ? (
                  <>
                    <Clock className="h-4 w-4" />
                    <span>Crew Already Dispatched</span>
                  </>
                ) : selectedReport.status === "RESOLVED" ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Ticket Resolved</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>Dispatch Crew</span>
                  </>
                )}
              </button>

              {/* Proof-of-Fix Closure Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Wrench className="h-4 w-4 text-sky-600" />
                    <h4 className="text-xs font-bold text-slate-900">
                      Proof-of-Fix Closure
                    </h4>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">
                    Gemini Vision QA
                  </span>
                </div>

                {afterImgUrl && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      “After” Repair Photo
                    </p>
                    <img
                      src={afterImgUrl}
                      alt="After repair photo"
                      className="w-full h-36 object-cover rounded-lg border border-slate-200 shadow-sm"
                    />
                  </div>
                )}

                <input
                  ref={afterFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAfterFileChange}
                  style={{
                    position: "absolute",
                    width: "1px",
                    height: "1px",
                    padding: 0,
                    margin: "-1px",
                    overflow: "hidden",
                    clip: "rect(0, 0, 0, 0)",
                    border: 0,
                  }}
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => afterFileInputRef.current?.click()}
                    className="flex-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition card-lift flex items-center justify-center gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {afterFile ? "Change After Photo" : "Upload After Photo"}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!afterFile || auditing}
                  onClick={handleRunAudit}
                  className="w-full rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none text-white font-bold py-2.5 px-4 text-xs transition card-lift flex items-center justify-center gap-2 disabled:cursor-not-allowed"
                >
                  {auditing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Gemini auditing before vs. after…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" />
                      <span>Run Gemini Proof-of-Fix Audit</span>
                    </>
                  )}
                </button>

                {/* Live Audit Result or Existing Stored Audit Note */}
                {latestAudit ? (
                  <div
                    className={`rounded-lg border p-3 space-y-1.5 text-xs ${
                      latestAudit.is_fixed
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-red-50 border-red-200 text-red-900"
                    } animate-slide-in-right`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">
                        {latestAudit.is_fixed
                          ? "Verdict: Verified Fixed"
                          : "Verdict: Not Fixed"}
                      </span>
                      <span className="font-mono font-bold">
                        {Math.round(latestAudit.confidence * 100)}% confidence
                      </span>
                    </div>
                    <p className="leading-relaxed">{latestAudit.audit_note}</p>
                  </div>
                ) : (
                  selectedReport.audit_note && (
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Audit / Dispatch Note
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

// Staggered animation helper
function animationStyle(delay: number) {
  return {
    animation: `fadeIn 0.4s ease-out ${delay}s both, slideUp 0.4s ease-out ${delay}s both`,
  } as React.CSSProperties;
}
