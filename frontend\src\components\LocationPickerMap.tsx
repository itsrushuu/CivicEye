"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

interface LocationPickerMapProps {
  latitude: number;
  longitude: number;
  onChange: (lat: number, lng: number) => void;
}

export default function LocationPickerMap({
  latitude,
  longitude,
  onChange,
}: LocationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const initializedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!containerRef.current) return;

    const map = L.map(containerRef.current, {
      center: [latitude, longitude],
      zoom: 15,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const pinIcon = L.divIcon({
      className: "civiceye-draggable-pin",
      html: `<div style="width:30px;height:30px;border-radius:9999px;background:#0284c7;border:3.5px solid #ffffff;box-shadow:0 6px 16px rgba(15,23,42,0.5);display:flex;align-items:center;justify-content:center;">
        <div style="width:10px;height:10px;border-radius:9999px;background:#ffffff;"></div>
      </div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });

    const marker = L.marker([latitude, longitude], {
      draggable: true,
      icon: pinIcon,
    }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      onChange(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
    });

    map.on("click", (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([lat, lng]);
      map.panTo([lat, lng], { animate: true });
      onChange(lat, lng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    initializedRef.current = true;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      initializedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // React to external lat/lng changes (e.g., GPS re-lock, preset selection)
  useEffect(() => {
    if (!initializedRef.current || !mapRef.current || !markerRef.current) return;
    markerRef.current.setLatLng([latitude, longitude]);
    mapRef.current.panTo([latitude, longitude], { animate: true });
  }, [latitude, longitude]);

  return (
    <div
      ref={containerRef}
      className="h-48 w-full rounded-xl overflow-hidden border border-slate-200 z-0 shadow-sm"
    />
  );
}
