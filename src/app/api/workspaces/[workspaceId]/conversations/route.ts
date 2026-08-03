import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { toConversationDto } from "@/lib/serializers";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ workspaceId: string }> };

/**
 * GET /api/workspaces/:workspaceId/conversations
 * Conversations are per-user: each member sees their own chats.
 */
export async function GET(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { workspaceId } = await ctx.params;
    await requireMembership(user.id, workspaceId);

    const conversations = await prisma.conversation.findMany({
      where: { workspaceId, userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { messages: true } } },
      take: 100,
    });

    return NextResponse.json({ conversations: conversations.map(toConversationDto) });
  } catch (error) {
    return handleRouteError(error);
  }
}
