import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";

export const GET = route({ label: "GET /api/version", auth: "public" }, () =>
  NextResponse.json(
    // The build id (unique per deploy, next.config.ts), so open tabs reload after every deploy
    { version: process.env.NEXT_PUBLIC_BUILD_ID ?? "unknown" },
    { headers: { "Cache-Control": "no-store" } },
  ),
);
