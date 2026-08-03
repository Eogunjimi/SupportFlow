import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { handleRouteError, readJson } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { toConversationDto } from "@/lib/serializers";
import { createConversationSchema } from "@/lib/validation";

export const runtime = "nodejs";

/** POST /api/conversations — create a conversation in a workspace. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = createConversationSchema.parse(await readJson(req));
    await requireMembership(user.id, body.workspaceId);

    const conversation = await prisma.conversation.create({
      data: {
        workspaceId: body.workspaceId,
        userId: user.id,
        title: body.title?.trim() || "New conversation",
      },
      include: { _count: { select: { messages: true } } },
    });

    return NextResponse.json(
      { conversation: toConversationDto(conversation) },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
