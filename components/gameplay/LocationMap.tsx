"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface LatLng {
  latitude: number;
  longitude: number;
}

interface LocationMapProps {
  value: LatLng | null;
  /** When set, a click on the map moves the pin. */
  onChange?: (value: LatLng) => void;
  className?: string;
}

// Brazil when nothing is pinned yet
const DEFAULT_CENTER: L.LatLngTuple = [-15.8, -47.9];

/** OpenStreetMap with one pin. Loaded only in the browser (see LocationMapLazy). */
export default function LocationMap({ value, onChange, className }: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.CircleMarker | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!container.current) return;
    const m = L.map(container.current, { scrollWheelZoom: Boolean(onChangeRef.current) });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => {
      onChangeRef.current?.({ latitude: e.latlng.lat, longitude: e.latlng.lng });
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!value) {
      marker.current?.remove();
      marker.current = null;
      if (!m.getZoom()) m.setView(DEFAULT_CENTER, 4);
      return;
    }
    const pos: L.LatLngTuple = [value.latitude, value.longitude];
    if (marker.current) marker.current.setLatLng(pos);
    else marker.current = L.circleMarker(pos, { radius: 9, weight: 3, color: "#7c3aed", fillOpacity: 0.6 }).addTo(m);
    m.setView(pos, Math.max(m.getZoom() || 0, 15));
  }, [value]);

  return <div ref={container} className={className ?? "h-64 w-full rounded-md border z-0"} />;
}
