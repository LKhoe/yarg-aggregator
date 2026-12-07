"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/** Leaflet touches `window` on import, so the map is client-only. */
export const LocationMapLazy = dynamic(() => import("./LocationMap"), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full rounded-md" />,
});

export function mapLinks(latitude: number, longitude: number) {
  return {
    osm: `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`,
    google: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
  };
}
