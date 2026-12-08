export type { AdminEventView, EventView, MediaSongView, MediaView, PlayView } from "@/lib/services/gameplay";

export interface EventListItem {
  id: string;
  date: string;
  locationName: string;
  shareToken: string | null;
  mediaCount: number;
  coverId: string | null;
}
