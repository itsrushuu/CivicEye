"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Flame, MapPin } from "lucide-react";
import type { Report } from "@/lib/types";

interface CommandMapProps {
  reports: Report[];
  selectedReportId: string | null;
  onSelectReport: (reportId: string) => void;
}

type ViewMode = "markers" | "heatmap";

function getMarkerColor(report: Report): string {
  if (report.status === "RESOLVED") return "#10b981";
  if (report.severity_score >= 8) return "#ef4444";
  if (report.severity_score >= 4) return "#f59e0b";
  return "#38bdf8";
}

export default function CommandMap({
  reports,
  selectedReportId,
  onSelectReport,
}: CommandMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const heatLayerRef = useRef<L.Layer | null>(null);
  const hasFittedBoundsRef = useRef<boolean>(false);

  const [viewMode, setViewMode] = useState<ViewMode>("markers");
  const [heatReady, setHeatReady] = useState<boolean>(false);
  const [mapError, setMapError] = useState<string | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      const map = L.map(containerRef.current, {
        center: [19.9975, 73.77],
        zoom: 12,
        zoomControl: true,
        attributionControl: true,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);

      mapRef.current = map;
      layerGroupRef.current = group;

      // Load leaflet.heat safely on client
      import("leaflet.heat")
        .then(() => {
          setHeatReady(true);
          setMapError(null);
        })
        .catch(() => {
          setHeatReady(false);
          setMapError("Heatmap layer unavailable — showing markers only.");
        });

      return () => {
        if (heatLayerRef.current) {
          map.removeLayer(heatLayerRef.current);
        }
        map.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
        heatLayerRef.current = null;
      };
    } catch (err) {
      setMapError("Failed to initialize map. Please refresh the page.");
      console.error("Leaflet init error:", err);
    }
  }, []);

  // Render markers or heatmap whenever reports, selection, or viewMode changes
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (heatLayerRef.current) {
      map.removeLayer(heatLayerRef.current);
      heatLayerRef.current = null;
    }

    if (reports.length === 0) return;

    if (viewMode === "markers") {
      reports.forEach((report) => {
        const color = getMarkerColor(report);
        const isSelected = report.id === selectedReportId;
        const size = isSelected ? 24 : 18;

        const icon = L.divIcon({
          className: "civiceye-map-marker",
          html: `<div style="
            width:${size}px;
            height:${size}px;
            border-radius:9999px;
            background:${color};
            border:${isSelected ? "3px solid #ffffff" : "2px solid #0f172a"};
            box-shadow:${
              isSelected
                ? `0 0 0 5px ${color}66, 0 4px 14px rgba(0,0,0,0.5)`
                : "0 2px 8px rgba(0,0,0,0.45)"
            };
            transition: all 0.2s ease;
          "></div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });

        const marker = L.marker([report.latitude, report.longitude], { icon });
        marker.bindTooltip(
          `<div style="padding:4px 8px; background:#0f172a; color:#ffffff; border-radius:6px; font-size:12px; white-space:nowrap;"><strong>${report.ticket_code}</strong> • ${report.category} (Sev ${report.severity_score}/10)</div>`,
          { direction: "top", offset: [0, -10], opacity: 0.95 }
        );
        marker.on("click", () => {
          onSelectReport(report.id);
        });
        marker.addTo(group);
      });
    } else {
      if (typeof (window as any).L?.heatLayer === "function" && heatReady) {
        const points: [number, number, number][] = reports.map((r) => {
          const baseWeight =
            r.status === "RESOLVED" ? 0.25 : r.severity_score / 10;
          const clusterBoost = Math.min(1.5, 1 + (r.report_count - 1) * 0.15);
          return [r.latitude, r.longitude, Math.min(1.0, baseWeight * clusterBoost)];
        });

        const heat = L.heatLayer(points, {
          radius: 34,
          blur: 24,
          maxZoom: 16,
          max: 1.0,
          gradient: {
            0.2: "#38bdf8",
            0.5: "#f59e0b",
            0.8: "#ef4444",
            1.0: "#991b1b",
          },
        });
        heat.addTo(map);
        heatLayerRef.current = heat;
      } else {
        // Fallback density circles
        reports.forEach((r) => {
          const color = getMarkerColor(r);
          L.circle([r.latitude, r.longitude], {
            radius: 180 + r.severity_score * 35,
            color: "transparent",
            fillColor: color,
            fillOpacity: 0.35,
          })
            .on("click", () => onSelectReport(r.id))
            .addTo(group);
        });
      }
    }

    if (!hasFittedBoundsRef.current) {
      const bounds = L.latLngBounds(
        reports.map((r) => [r.latitude, r.longitude] as [number, number])
      );
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
        hasFittedBoundsRef.current = true;
      }
    }
  }, [reports, selectedReportId, viewMode, heatReady, mapError, onSelectReport]);

  // Pan smoothly to selected report when selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedReportId) return;
    const target = reports.find((r) => r.id === selectedReportId);
    if (target) {
      map.panTo([target.latitude, target.longitude], { animate: true, duration: 1 });
    }
  }, [selectedReportId, reports]);

  if (mapError) {
    return (
      <div className="relative h-full w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-900/50 flex items-center justify-center p-4">
        <div className="text-center text-slate-400 text-xs">
          <MapPin className="h-5 w-5 mb-2 text-slate-500" />
          <p>{mapError}</p>
        </div>
        <div ref={containerRef} className="absolute inset-0 h-full w-full z-0" />
      </div>
    );
  }

  return (
    <div className="relative h-full w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-900/50">
      {/* View Mode Toggle + Legend */}
      <div className="absolute top-3 right-3 z-[400] flex items-center gap-1 rounded-xl bg-slate-950/90 backdrop-blur border border-slate-700 p-1 shadow-xl">
        <button
          type="button"
          onClick={() => setViewMode("markers")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
            viewMode === "markers"
              ? "bg-sky-500 text-slate-950 shadow-sm"
              : "text-slate-300 hover:text-white hover:bg-slate-800"
          }`}
        >
          <MapPin className="h-3.5 w-3.5" />
          <span>Markers</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("heatmap")}
          disabled={!heatReady}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
            viewMode === "heatmap"
              ? "bg-amber-500 text-slate-950 shadow-sm"
              : heatReady
                ? "text-slate-300 hover:text-white hover:bg-slate-800"
                : "text-slate-500 bg-slate-800 cursor-not-allowed"
          }`}
        >
          <Flame className="h-3.5 w-3.5" />
          <span>Heatmap</span>
        </button>
      </div>

      {/* Bottom Legend */}
      <div className="absolute bottom-3 left-3 z-[400] flex items-center gap-3 rounded-xl bg-slate-950/90 backdrop-blur border border-slate-700 px-3 py-1.5 text-[10px] font-medium text-slate-200 shadow-lg">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500 shadow-sm" />
          High (8–10)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-sm" />
          Medium (4–7)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-sm" />
          Resolved
        </span>
      </div>

      <div ref={containerRef} className="h-full w-full min-h-[420px] z-0" />
    </div>
  );
}
