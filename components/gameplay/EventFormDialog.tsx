"use client";

import { useState } from "react";
import { toast } from "sonner";
import { MapPin, X } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LocationMapLazy } from "./LocationMapLazy";
import { fromLocalInput, toLocalInput } from "./format";
import type { AdminEventView } from "./types";

interface EventFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this event; create a new one when absent. */
  event?: AdminEventView;
  onSaved: (event: AdminEventView) => void;
}

export function EventFormDialog({ open, onOpenChange, event, onSaved }: EventFormDialogProps) {
  const { t } = useTranslations();
  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [startsAt, setStartsAt] = useState(toLocalInput(event?.startsAt ?? new Date().toISOString()));
  const [endsAt, setEndsAt] = useState(toLocalInput(event?.endsAt ?? null));
  const [locationName, setLocationName] = useState(event?.locationName ?? "");
  const [pin, setPin] = useState(
    event?.latitude != null && event.longitude != null ? { latitude: event.latitude, longitude: event.longitude } : null,
  );
  const [showMap, setShowMap] = useState(Boolean(pin));
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(event ? `/api/gameplay/events/${event.id}` : "/api/gameplay/events", {
        method: event ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          startsAt: fromLocalInput(startsAt),
          endsAt: fromLocalInput(endsAt),
          locationName,
          latitude: pin?.latitude ?? null,
          longitude: pin?.longitude ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t("gameplay.saveError"));
        return;
      }
      toast.success(t("gameplay.saved"));
      onSaved(data.event);
      onOpenChange(false);
    } catch {
      toast.error(t("gameplay.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl overflow-y-auto">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{event ? t("gameplay.editEvent") : t("gameplay.newEvent")}</DialogTitle>
            <DialogDescription>{t("gameplay.eventFormDescription")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="gp-title">{t("gameplay.fields.title")}</Label>
            <Input id="gp-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="gp-start">{t("gameplay.fields.startsAt")}</Label>
              <Input
                id="gp-start"
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gp-end">{t("gameplay.fields.endsAt")}</Label>
              <Input id="gp-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="gp-location">{t("gameplay.fields.location")}</Label>
            <div className="flex gap-2">
              <Input
                id="gp-location"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder={t("gameplay.fields.locationPlaceholder")}
                maxLength={200}
              />
              <Button
                type="button"
                variant={showMap ? "secondary" : "outline"}
                onClick={() => setShowMap((v) => !v)}
                aria-pressed={showMap}
              >
                <MapPin className="h-4 w-4" />
                <span className="hidden sm:inline">{t("gameplay.fields.pinOnMap")}</span>
              </Button>
            </div>
            {showMap && (
              <div className="space-y-2">
                <LocationMapLazy value={pin} onChange={setPin} />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{pin ? t("gameplay.fields.pinSet") : t("gameplay.fields.pinHint")}</span>
                  {pin && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPin(null)}>
                      <X className="h-3 w-3" />
                      {t("gameplay.fields.removePin")}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="gp-description">{t("gameplay.fields.description")}</Label>
            <Textarea
              id="gp-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={4000}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("gameplay.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !title.trim() || !startsAt}>
              {t("gameplay.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
