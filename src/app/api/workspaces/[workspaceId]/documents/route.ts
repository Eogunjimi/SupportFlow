import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { toDocumentDto } from "@/lib/serializers";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ workspaceId: string }> };

/** GET /api/workspaces/:workspaceId/documents — list workspace documents. */
export async function GET(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { workspaceId } = await ctx.params;
    await requireMembership(user.id, workspaceId);

    const documents = await prisma.document.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { chunks: true } } },
      take: 500,
    });

    return NextResponse.json({ documents: documents.map(toDocumentDto) });
  } catch (error) {
    return handleRouteError(error);
  }
}
