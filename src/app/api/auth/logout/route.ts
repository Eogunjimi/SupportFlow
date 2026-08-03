import { NextResponse } from "next/server";

import { clearSessionCookie } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";

export const runtime = "nodejs";

/** POST /api/auth/logout */
export async function POST() {
  try {
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
