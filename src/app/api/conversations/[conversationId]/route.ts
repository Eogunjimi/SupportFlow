import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { toConversationDto, toMessageDto } from "@/lib/serializers";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ conversationId: string }> };

async function loadOwnedConversation(conversationId: string, userId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { _count: { select: { messages: true } } },
  });
  // 404 (not 403) to avoid leaking the existence of other users' conversations.
  if (!conversation || conversation.userId !== userId) {
    throw new ApiError(404, "Conversation not found");
  }
  return conversation;
}

/** GET /api/conversations/:conversationId — conversation with full message history. */
export async function GET(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { conversationId } = await ctx.params;
    const conversation = await loadOwnedConversation(conversationId, user.id);

    const messages = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "asc" },
      take: 500,
    });

    return NextResponse.json({
      conversation: {
        ...toConversationDto(conversation),
        messages: messages.map(toMessageDto),
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** DELETE /api/conversations/:conversationId */
export async function DELETE(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { conversationId } = await ctx.params;
    await loadOwnedConversation(conversationId, user.id);

    await prisma.conversation.delete({ where: { id: conversationId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
