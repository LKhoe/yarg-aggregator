import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

export const GET = route({ label: "GET /api/health", auth: "public" }, async () => {
  try {
    await db.execute(sql`SELECT 1`);
    return { status: "ok" };
  } catch {
    return NextResponse.json({ status: "error" }, { status: 503 });
  }
});
