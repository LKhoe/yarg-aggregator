"use client";

import { CalendarDays, ExternalLink, MapPin } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { LocationMapLazy, mapLinks } from "./LocationMapLazy";
import { formatEventWhen } from "./format";
import type { EventView } from "./types";

/** When/where block of an event, shared by the admin page and the shared link page. */
export function EventDetails({ event }: { event: EventView }) {
  const { t, locale } = useTranslations();
  const pin = event.latitude !== null && event.longitude !== null ? { latitude: event.latitude, longitude: event.longitude } : null;
  const links = pin ? mapLinks(pin.latitude, pin.longitude) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <CalendarDays className="h-4 w-4 shrink-0" />
          {formatEventWhen(locale, event.startsAt, event.endsAt)}
        </span>
        {(event.locationName || links) && (
          <span className="flex flex-wrap items-center gap-x-1.5">
            <MapPin className="h-4 w-4 shrink-0" />
            {event.locationName}
            {links && (
              <a
                href={links.google}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-primary hover:underline"
              >
                {t("gameplay.openInMaps")}
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </span>
        )}
      </div>
      {event.description && <p className="whitespace-pre-line text-sm">{event.description}</p>}
      {pin && <LocationMapLazy value={pin} className="h-48 w-full rounded-md border z-0" />}
    </div>
  );
}
