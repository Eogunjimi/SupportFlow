import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { toWorkspaceDto } from "@/lib/serializers";

export const runtime = "nodejs";

/** GET /api/auth/me — current session user + their workspaces (or null). */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ user: null, workspaces: [] });

    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: user.id },
      include: { workspace: true },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({
      user,
      workspaces: memberships.map(toWorkspaceDto),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
