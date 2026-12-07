export type { AdminEventView, EventView, MediaSongView, MediaView } from "@/lib/services/gameplay";

export interface EventListItem {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  locationName: string | null;
  shareToken: string | null;
  mediaCount: number;
  coverId: string | null;
}
