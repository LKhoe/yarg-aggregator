import {
  pgTable,
  text,
  integer,
  timestamp,
  pgEnum,
  boolean,
  index,
  uniqueIndex,
  jsonb,
  bigint,
  doublePrecision,
  date,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import type { FetchGap, FetchParseIssue } from "@/types";

// Enums
export const sourceEnum = pgEnum("source", ["enchor", "rhythmverse"]);
export const roleEnum = pgEnum("role", ["user", "moderator", "admin"]);
export const fetchRunStatusEnum = pgEnum("fetch_run_status", [
  "queued",
  "running",
  "completed",
  "completed_with_errors",
  "failed",
  "cancelled",
  "interrupted",
]);
export const fetchRunModeEnum = pgEnum("fetch_run_mode", ["incremental", "full"]);
export const gameplayMediaKindEnum = pgEnum("gameplay_media_kind", ["video", "photo"]);
export const gameplayMediaStatusEnum = pgEnum("gameplay_media_status", ["uploading", "ready"]);
export const chatMessageRoleEnum = pgEnum("chat_message_role", [
  "user",
  "assistant",
]);

// Better Auth tables
export const user = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$default(() => randomUUID()),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false),
  image: text("image"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// User profile (extends Better Auth user with additional fields)
export const userProfile = pgTable(
  "user_profile",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull().unique(),
    avatarUrl: text("avatar_url"),
    role: roleEnum("role").notNull().default("user"),
    preferredLanguage: text("preferred_language"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("user_profile_user_id_idx").on(table.userId),
    index("user_profile_display_name_idx").on(table.displayName),
  ],
);

// Trusted devices for users
export const trustedDevice = pgTable(
  "trusted_device",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    browser: text("browser"),
    os: text("os"),
    lastUsedAt: timestamp("last_used_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("trusted_device_user_id_idx").on(table.userId)],
);

// Rate limiting attempts
export const rateLimitAttempt = pgTable(
  "rate_limit_attempt",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    identifier: text("identifier").notNull(),
    identifierType: text("identifier_type").notNull(), // "ip" | "account"
    attemptCount: integer("attempt_count").notNull().default(0),
    lockedUntil: timestamp("locked_until"),
    windowStart: timestamp("window_start").defaultNow().notNull(),
  },
  (table) => [
    index("rate_limit_identifier_idx").on(table.identifier, table.identifierType),
  ],
);

// Song lists (favorites + custom lists)
export const songList = pgTable(
  "song_list",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    isFavorites: boolean("is_favorites").notNull().default(false),
    isPublic: boolean("is_public").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("song_list_user_id_idx").on(table.userId),
    index("song_list_slug_idx").on(table.slug),
    index("song_list_user_public_idx").on(table.userId, table.isPublic),
  ],
);

// Song list items (join table)
export const songListItem = pgTable(
  "song_list_item",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    listId: text("list_id")
      .notNull()
      .references(() => songList.id, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => song.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at").defaultNow().notNull(),
  },
  (table) => [
    index("song_list_item_list_id_idx").on(table.listId),
    index("song_list_item_song_id_idx").on(table.songId),
  ],
);

// Music tables - Normalized structure
export const artist = pgTable(
  "artist",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    name: text("name").notNull().unique(),
    // nameKey(name) (services/names/name-key.ts): the identity used to find/merge rows. Filled for
    // existing rows by scripts/dedupe-names.ts on container start; always set by the song pipeline.
    nameKey: text("name_key").unique(),
    // Where the artist is from (services/origin): "br" | "not_br" | "pending" (needs an admin) | null
    // (no signal). Derived: `artist_origin_decision` wins, otherwise the detector. Recomputed on
    // container start and after each fetch run, so it never needs a migration of its own.
    origin: text("origin"),
    // "auto" (detector) | "admin" | "guess" (initial guess, see services/origin/initial-guesses.ts)
    originSource: text("origin_source"),
  },
  (table) => [index("artist_origin_idx").on(table.origin).where(sql`${table.origin} IS NOT NULL`)],
);

// An admin's (or the initial guess's) origin for an artist, by name_key: survives merges, the
// deletion of artists left without songs and their re-creation by a later fetch.
export const artistOriginDecision = pgTable("artist_origin_decision", {
  nameKey: text("name_key").primaryKey(),
  origin: text("origin").notNull(), // "br" | "not_br"
  source: text("source").notNull(), // "admin" | "guess"
  decidedBy: text("decided_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const album = pgTable("album", {
  id: text("id")
    .primaryKey()
    .$default(() => randomUUID()),
  name: text("name").notNull().unique(),
  // nameKey(name) (services/names/name-key.ts): the identity used to find/merge rows. Filled for
  // existing rows by scripts/dedupe-names.ts on container start; always set by the song pipeline.
  nameKey: text("name_key").unique(),
});

export const genre = pgTable("genre", {
  id: text("id")
    .primaryKey()
    .$default(() => randomUUID()),
  name: text("name").notNull().unique(),
  // nameKey(name) (services/names/name-key.ts): the identity used to find/merge rows. Filled for
  // existing rows by scripts/dedupe-names.ts on container start; always set by the song pipeline.
  nameKey: text("name_key").unique(),
});

// Manual or lossy-repair merges: a name whose key is alias_key is stored under target_key.
export const nameAlias = pgTable(
  "name_alias",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    kind: text("kind").notNull(), // "artist" | "album" | "genre"
    aliasKey: text("alias_key").notNull(),
    targetKey: text("target_key").notNull(),
    targetName: text("target_name").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("name_alias_kind_alias_key_uidx").on(table.kind, table.aliasKey)],
);

// "Not the same": review suggestions (services/names/review.ts) an admin dismissed.
export const nameReviewIgnore = pgTable(
  "name_review_ignore",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    kind: text("kind").notNull(),
    signature: text("signature").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("name_review_ignore_kind_signature_uidx").on(table.kind, table.signature)],
);

export const song = pgTable(
  "song",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    key: text("key").notNull().unique(),
    title: text("title").notNull(),
    year: integer("year"),
    artistId: text("artist_id")
      .notNull()
      .references(() => artist.id),
    albumId: text("album_id").references(() => album.id),
    genreId: text("genre_id").references(() => genre.id),
    albumImageUrl: text("album_image_url"),
    previewUrl: text("preview_url"),
    charter: text("charter"),
    diffGuitar: integer("diff_guitar"),
    diffBass: integer("diff_bass"),
    diffDrums: integer("diff_drums"),
    diffKeys: integer("diff_keys"),
    diffVocals: integer("diff_vocals"),
    vocalParts: integer("vocal_parts"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("song_created_at_idx").on(table.createdAt.desc(), table.id.asc()),
    index("song_diff_guitar_idx").on(table.diffGuitar),
    index("song_diff_bass_idx").on(table.diffBass),
    index("song_diff_drums_idx").on(table.diffDrums),
    index("song_diff_keys_idx").on(table.diffKeys),
    index("song_diff_vocals_idx").on(table.diffVocals),
    index("song_artist_id_idx").on(table.artistId),
    index("song_album_id_idx").on(table.albumId),
    index("song_genre_id_idx").on(table.genreId),
    // Partial: the decade filter (year BETWEEN ...) never matches NULL years
    index("song_year_idx").on(table.year).where(sql`${table.year} IS NOT NULL`),
  ],
);

export const downloadUrl = pgTable(
  "download_url",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    url: text("url").notNull(),
    source: text("source").notNull(),
    songId: text("song_id")
      .notNull()
      .references(() => song.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("download_url_song_id_idx").on(table.songId),
    index("download_url_source_idx").on(table.source),
    index("download_url_song_source_idx").on(table.songId, table.source),
  ],
);

// Provider table
export const provider = pgTable("provider", {
  id: text("id").primaryKey(),
  name: sourceEnum("name").notNull().unique(),
  lastSuccessfulFetch: timestamp("last_successful_fetch"),
  // Newest sourceUpdatedAt known to be fully ingested: the next incremental
  // fetch stops a little below it. Never moves past an unfilled gap.
  sourceCursor: timestamp("source_cursor"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// One provider fetch (or its gap retries): progress, failures and outcome
export const providerFetchRun = pgTable(
  "provider_fetch_run",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    source: sourceEnum("source").notNull(),
    mode: fetchRunModeEnum("mode").notNull(),
    status: fetchRunStatusEnum("status").notNull().default("queued"),
    cutoff: timestamp("cutoff"),
    currentPage: integer("current_page").notNull().default(0),
    totalPages: integer("total_pages"),
    pageMap: text("page_map").notNull().default(""),
    songsFetched: integer("songs_fetched").notNull().default(0),
    added: integer("added").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    ignored: integer("ignored").notNull().default(0),
    parseIssues: integer("parse_issues").notNull().default(0),
    newestSeenAt: timestamp("newest_seen_at"),
    oldestSeenAt: timestamp("oldest_seen_at"),
    gaps: jsonb("gaps").$type<FetchGap[]>().notNull().default([]),
    issues: jsonb("issues").$type<FetchParseIssue[]>().notNull().default([]),
    error: text("error"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("provider_fetch_run_source_created_idx").on(
      table.source,
      table.createdAt,
    ),
    index("provider_fetch_run_status_idx").on(table.status),
  ],
);

// Installation table - tracks game installations (YARG instances)
export const installation = pgTable(
  "installation",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    name: text("name").notNull(),
    path: text("path"),
    // The installation preselected in installation pickers (song table, lists,
    // intersection). At most one row is the default (partial unique index).
    isDefault: boolean("is_default").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("installation_name_idx").on(table.name),
    uniqueIndex("installation_single_default_uidx")
      .on(table.isDefault)
      .where(sql`${table.isDefault}`),
  ],
);

// Installation-Song join table - tracks which songs are installed in each installation
export const installationSong = pgTable(
  "installation_song",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    installationId: text("installation_id")
      .notNull()
      .references(() => installation.id, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => song.id, { onDelete: "cascade" }),
    installedAt: timestamp("installed_at").defaultNow().notNull(),
  },
  (table) => [
    index("installation_song_installation_id_idx").on(table.installationId),
    index("installation_song_song_id_idx").on(table.songId),
    index("installation_song_compound_idx").on(table.installationId, table.songId),
  ],
);

// Agent conversations
export const agentConversation = pgTable(
  "agent_conversation",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title"),
    model: text("model"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("agent_conversation_user_id_idx").on(table.userId),
    index("agent_conversation_updated_at_idx").on(table.updatedAt.desc()),
  ],
);

export const agentMessage = pgTable(
  "agent_message",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => agentConversation.id, { onDelete: "cascade" }),
    role: chatMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    model: text("model"),
    toolCalls: text("tool_calls"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("agent_message_conversation_id_idx").on(table.conversationId),
    index("agent_message_created_at_idx").on(table.createdAt.asc()),
  ],
);

// Gameplay events: where and when people played, with the videos and photos taken there.
// Admin/moderator only; an event can be shared through a link + a short key (lib/services/gameplay-share.ts).
export const gameplayEvent = pgTable(
  "gameplay_event",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    // No stored title: it is shown as "<place> · <date>" in the viewer's locale (components/gameplay/format.ts)
    description: text("description"),
    // Calendar day only ("2026-12-10"), no time
    date: date("date", { mode: "string" }).notNull(),
    locationName: text("location_name").notNull(),
    // Optional map pin (WGS84)
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    // Share link: random token in the URL + scrypt hash of the key. Null token = not shared.
    shareToken: text("share_token").unique(),
    shareKeyHash: text("share_key_hash"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("gameplay_event_date_idx").on(table.date.desc())],
);

export const gameplayMedia = pgTable(
  "gameplay_media",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    eventId: text("event_id")
      .notNull()
      .references(() => gameplayEvent.id, { onDelete: "cascade" }),
    kind: gameplayMediaKindEnum("kind").notNull(),
    status: gameplayMediaStatusEnum("status").notNull().default("uploading"),
    objectKey: text("object_key").notNull(),
    thumbKey: text("thumb_key"),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    width: integer("width"),
    height: integer("height"),
    durationMs: integer("duration_ms"),
    // false when the browser could not compress the video and the original was uploaded
    compressed: boolean("compressed").default(true).notNull(),
    caption: text("caption"),
    // S3 multipart upload in progress (videos): id + ETags of the parts received so far
    uploadId: text("upload_id"),
    uploadParts: jsonb("upload_parts").$type<{ n: number; etag: string }[]>().default([]).notNull(),
    uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("gameplay_media_event_id_idx").on(table.eventId, table.createdAt),
    index("gameplay_media_status_idx").on(table.status, table.createdAt),
  ],
);

// Songs played in a video or shown in a photo; a video can hold several, each from a moment of it.
export const gameplayMediaSong = pgTable(
  "gameplay_media_song",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    mediaId: text("media_id")
      .notNull()
      .references(() => gameplayMedia.id, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => song.id, { onDelete: "cascade" }),
    // Where the song starts in the video, in seconds (null = not set / photo)
    startSeconds: integer("start_seconds"),
  },
  (table) => [
    index("gameplay_media_song_media_id_idx").on(table.mediaId),
    index("gameplay_media_song_song_id_idx").on(table.songId),
  ],
);

// Songs played at an event, imported from YARG's score history (scores.db, read in the browser).
// Title/artist are kept as YARG wrote them; songId links to the catalog when songKey matches.
export const gameplayEventPlay = pgTable(
  "gameplay_event_play",
  {
    id: text("id")
      .primaryKey()
      .$default(() => randomUUID()),
    eventId: text("event_id")
      .notNull()
      .references(() => gameplayEvent.id, { onDelete: "cascade" }),
    // When + which chart (lib/yarg-history.ts): importing the same file again adds nothing
    sourceKey: text("source_key").notNull(),
    playedAt: timestamp("played_at").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    charter: text("charter"),
    songId: text("song_id").references(() => song.id, { onDelete: "set null" }),
    bandScore: integer("band_score").notNull(),
    bandStars: integer("band_stars").notNull(),
    songSpeed: doublePrecision("song_speed").notNull(),
    hasBots: boolean("has_bots").default(false).notNull(),
    players: jsonb("players")
      .$type<
        {
          name: string | null;
          instrument: string;
          difficulty: string;
          score: number;
          stars: number;
          percent: number | null;
          isFc: boolean;
        }[]
      >()
      .default([])
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("gameplay_event_play_source_idx").on(table.eventId, table.sourceKey),
    index("gameplay_event_play_event_idx").on(table.eventId, table.playedAt),
  ],
);

// Relations
export const userRelations = relations(user, ({ one, many }) => ({
  accounts: many(account),
  sessions: many(session),
  profile: one(userProfile),
  trustedDevices: many(trustedDevice),
  songLists: many(songList),
  agentConversations: many(agentConversation),
}));

export const userProfileRelations = relations(userProfile, ({ one }) => ({
  user: one(user, {
    fields: [userProfile.userId],
    references: [user.id],
  }),
}));

export const trustedDeviceRelations = relations(trustedDevice, ({ one }) => ({
  user: one(user, {
    fields: [trustedDevice.userId],
    references: [user.id],
  }),
}));

export const songListRelations = relations(songList, ({ one, many }) => ({
  user: one(user, {
    fields: [songList.userId],
    references: [user.id],
  }),
  items: many(songListItem),
}));

export const songListItemRelations = relations(songListItem, ({ one }) => ({
  list: one(songList, {
    fields: [songListItem.listId],
    references: [songList.id],
  }),
  song: one(song, {
    fields: [songListItem.songId],
    references: [song.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const artistRelations = relations(artist, ({ many }) => ({
  songs: many(song),
}));

export const albumRelations = relations(album, ({ many }) => ({
  songs: many(song),
}));

export const genreRelations = relations(genre, ({ many }) => ({
  songs: many(song),
}));

export const songRelations = relations(song, ({ one, many }) => ({
  artist: one(artist, {
    fields: [song.artistId],
    references: [artist.id],
  }),
  album: one(album, {
    fields: [song.albumId],
    references: [album.id],
  }),
  genre: one(genre, {
    fields: [song.genreId],
    references: [genre.id],
  }),
  downloads: many(downloadUrl),
  installations: many(installationSong),
  listItems: many(songListItem),
}));

export const installationRelations = relations(installation, ({ many }) => ({
  songs: many(installationSong),
}));

export const installationSongRelations = relations(
  installationSong,
  ({ one }) => ({
    installation: one(installation, {
      fields: [installationSong.installationId],
      references: [installation.id],
    }),
    song: one(song, {
      fields: [installationSong.songId],
      references: [song.id],
    }),
  }),
);

export const downloadUrlRelations = relations(downloadUrl, ({ one }) => ({
  song: one(song, {
    fields: [downloadUrl.songId],
    references: [song.id],
  }),
}));

export const agentConversationRelations = relations(
  agentConversation,
  ({ one, many }) => ({
    user: one(user, {
      fields: [agentConversation.userId],
      references: [user.id],
    }),
    messages: many(agentMessage),
  }),
);

export const agentMessageRelations = relations(agentMessage, ({ one }) => ({
  conversation: one(agentConversation, {
    fields: [agentMessage.conversationId],
    references: [agentConversation.id],
  }),
}));

// Types for use in the application
export type Artist = typeof artist.$inferSelect;
export type NewArtist = typeof artist.$inferInsert;
export type Album = typeof album.$inferSelect;
export type NewAlbum = typeof album.$inferInsert;
export type Genre = typeof genre.$inferSelect;
export type NewGenre = typeof genre.$inferInsert;
export type Song = typeof song.$inferSelect;
export type NewSong = typeof song.$inferInsert;
export type DownloadUrl = typeof downloadUrl.$inferSelect;
export type NewDownloadUrl = typeof downloadUrl.$inferInsert;
export type Provider = typeof provider.$inferSelect;
export type NewProvider = typeof provider.$inferInsert;
export type ProviderFetchRun = typeof providerFetchRun.$inferSelect;
export type NewProviderFetchRun = typeof providerFetchRun.$inferInsert;
export type User = typeof user.$inferSelect;
export type NewUser = typeof user.$inferInsert;
export type Installation = typeof installation.$inferSelect;
export type NewInstallation = typeof installation.$inferInsert;
export type InstallationSong = typeof installationSong.$inferSelect;
export type NewInstallationSong = typeof installationSong.$inferInsert;
export type UserProfile = typeof userProfile.$inferSelect;
export type NewUserProfile = typeof userProfile.$inferInsert;
export type TrustedDevice = typeof trustedDevice.$inferSelect;
export type NewTrustedDevice = typeof trustedDevice.$inferInsert;
export type RateLimitAttempt = typeof rateLimitAttempt.$inferSelect;
export type NewRateLimitAttempt = typeof rateLimitAttempt.$inferInsert;
export type SongList = typeof songList.$inferSelect;
export type NewSongList = typeof songList.$inferInsert;
export type SongListItem = typeof songListItem.$inferSelect;
export type NewSongListItem = typeof songListItem.$inferInsert;
export type AgentConversation = typeof agentConversation.$inferSelect;
export type NewAgentConversation = typeof agentConversation.$inferInsert;
export type AgentMessage = typeof agentMessage.$inferSelect;
export type NewAgentMessage = typeof agentMessage.$inferInsert;
export type Role = (typeof roleEnum.enumValues)[number];
export type GameplayEvent = typeof gameplayEvent.$inferSelect;
export type GameplayMedia = typeof gameplayMedia.$inferSelect;
export type GameplayEventPlay = typeof gameplayEventPlay.$inferSelect;
export type GameplayMediaKind = (typeof gameplayMediaKindEnum.enumValues)[number];
