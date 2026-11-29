import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    // The build id (unique per deploy, next.config.ts), so open tabs reload after every deploy
    { version: process.env.NEXT_PUBLIC_BUILD_ID ?? "unknown" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
