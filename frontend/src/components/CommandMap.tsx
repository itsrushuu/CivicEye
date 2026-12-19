"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Report } from "@/lib/types";

export interface MapFlyTarget {
  lat: number;
  lng: number;
  zoom: number;
  nonce: number;
}

export interface NearMeZone {
  lat: number;
  lng: number;
  radiusKm: number;
}

interface CommandMapProps {
  reports: Report[];
  selectedReportId: string | null;
  onSelectReport: (reportId: string) => void;
  flyTarget?: MapFlyTarget | null;
  fitTrigger?: number;
  nearMeZone?: NearMeZone | null;
}

type ViewMode = "pins" | "heatmap";

function getMarkerColor(report: Report): string {
  if (report.status === "RESOLVED") return "#059669"; // emerald
  if (report.severity_score >= 8) return "#DC2626"; // red
  if (report.severity_score >= 4) return "#D97706"; // amber
  return "#475569"; // slate
}

export default function CommandMap({
  reports,
  selectedReportId,
  onSelectReport,
  flyTarget = null,
  fitTrigger = 0,
  nearMeZone = null,
}: CommandMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const zoneLayerRef = useRef<L.LayerGroup | null>(null);
  const heatLayerRef = useRef<L.Layer | null>(null);
  const hasFittedBoundsRef = useRef<boolean>(false);
  const prevSelectedIdRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>("pins");
  const [heatReady, setHeatReady] = useState<boolean>(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [19.9975, 73.77],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const zoneGroup = L.layerGroup().addTo(map);
    const group = L.layerGroup().addTo(map);

    mapRef.current = map;
    zoneLayerRef.current = zoneGroup;
    layerGroupRef.current = group;

    (window as unknown as { L: typeof L }).L = L;
    import("leaflet.heat")
      .then(() => {
        setHeatReady(true);
      })
      .catch(() => {
        setHeatReady(false);
      });

    return () => {
      map.remove();
      mapRef.current = null;
      zoneLayerRef.current = null;
      layerGroupRef.current = null;
      heatLayerRef.current = null;
    };
  }, []);

  // Render Near Me 5km radius ring & officer marker
  useEffect(() => {
    const zoneGroup = zoneLayerRef.current;
    if (!zoneGroup) return;
    zoneGroup.clearLayers();

    if (!nearMeZone) return;

    L.circle([nearMeZone.lat, nearMeZone.lng], {
      radius: nearMeZone.radiusKm * 1000,
      color: "#0F172A",
      weight: 1.5,
      dashArray: "4 4",
      fillColor: "#0F172A",
      fillOpacity: 0.04,
      interactive: false,
    }).addTo(zoneGroup);

    const officerIcon = L.divIcon({
      className: "civiceye-officer-pin",
      html: `<div style="width:12px;height:12px;border-radius:9999px;background:#0F172A;border:2px solid #ffffff;box-shadow:0 0 0 3px rgba(15,23,42,0.2);"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });
    L.marker([nearMeZone.lat, nearMeZone.lng], {
      icon: officerIcon,
      interactive: false,
    }).addTo(zoneGroup);
  }, [nearMeZone]);

  // Render markers or heatmap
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

    if (viewMode === "pins") {
      reports.forEach((report) => {
        const color = getMarkerColor(report);
        const isSelected = report.id === selectedReportId;
        const size = isSelected ? 18 : 14;

        const icon = L.divIcon({
          className: "civiceye-map-marker",
          html: `<div style="
            width:${size}px;
            height:${size}px;
            border-radius:9999px;
            background:${color};
            border:2.5px solid #ffffff;
            box-shadow:${
              isSelected
                ? `0 0 0 3px #0F172A, 0 2px 6px rgba(15,23,42,0.35)`
                : "0 1px 4px rgba(15,23,42,0.3)"
            };
          "></div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });

        const marker = L.marker([report.latitude, report.longitude], { icon });
        marker.bindTooltip(
          `<span style="font-family:monospace;font-weight:600;">${report.ticket_code}</span> ${report.category} (${report.severity_score}/10)`,
          { direction: "top", offset: [0, -8] }
        );
        marker.on("click", () => {
          onSelectReport(report.id);
        });
        marker.addTo(group);
      });
    } else {
      const points: L.HeatLatLngTuple[] = reports.map((r) => {
        const baseWeight = r.status === "RESOLVED" ? 0.25 : r.severity_score / 10;
        const clusterBoost = Math.min(1.5, 1 + (r.report_count - 1) * 0.15);
        return [r.latitude, r.longitude, Math.min(1.0, baseWeight * clusterBoost)];
      });

      if (typeof L.heatLayer === "function") {
        const heat = L.heatLayer(points, {
          radius: 32,
          blur: 22,
          maxZoom: 16,
          max: 1.0,
          gradient: {
            0.25: "#94A3B8",
            0.55: "#D97706",
            0.85: "#DC2626",
            1.0: "#991B1B",
          },
        });
        heat.addTo(map);
        heatLayerRef.current = heat;
      } else {
        reports.forEach((r) => {
          const color = getMarkerColor(r);
          L.circle([r.latitude, r.longitude], {
            radius: 180 + r.severity_score * 35,
            color: "transparent",
            fillColor: color,
            fillOpacity: 0.3,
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
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
        hasFittedBoundsRef.current = true;
      }
    }
  }, [reports, selectedReportId, viewMode, heatReady, onSelectReport]);

  // Smoothly flyTo searched location or Near Me center
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTarget) return;
    map.flyTo([flyTarget.lat, flyTarget.lng], flyTarget.zoom, {
      duration: 1.0,
    });
  }, [flyTarget]);

  // Re-fit all current markers when Clear/Reset is triggered
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitTrigger === 0 || reports.length === 0) return;
    const bounds = L.latLngBounds(
      reports.map((r) => [r.latitude, r.longitude] as [number, number])
    );
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTrigger]);

  // Pan smoothly only when the selectedReportId actually changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedReportId) return;
    if (prevSelectedIdRef.current === selectedReportId) return;
    prevSelectedIdRef.current = selectedReportId;
    const target = reports.find((r) => r.id === selectedReportId);
    if (target) {
      map.panTo([target.latitude, target.longitude], { animate: true });
    }
  }, [selectedReportId, reports]);

  return (
    <div className="relative h-full w-full bg-[#F8FAFC]">
      {/* Minimal Floating Segmented Toggle */}
      <div className="absolute top-3 right-3 z-[400] inline-flex items-center rounded-lg bg-white border border-slate-200 p-0.5">
        <button
          type="button"
          onClick={() => setViewMode("pins")}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
            viewMode === "pins"
              ? "bg-[#0F172A] text-white"
              : "text-[#475569] hover:text-[#0F172A]"
          }`}
        >
          Pins
        </button>
        <button
          type="button"
          onClick={() => setViewMode("heatmap")}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
            viewMode === "heatmap"
              ? "bg-[#0F172A] text-white"
              : "text-[#475569] hover:text-[#0F172A]"
          }`}
        >
          Heatmap
        </button>
      </div>

      {/* Minimal Map Legend */}
      <div className="absolute bottom-3 left-3 z-[400] flex items-center gap-3 rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-[#475569]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
          High
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#D97706]" />
          Medium
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#059669]" />
          Resolved
        </span>
      </div>

      <div ref={containerRef} className="h-full w-full min-h-[380px] z-0" />
    </div>
  );
}
