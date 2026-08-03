import { Prisma } from "@prisma/client";

import { requireUser } from "@/lib/auth";
import { streamChatCompletion } from "@/lib/ai";
import { ApiError, handleRouteError, readJson } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import {
  buildChatMessages,
  buildCitations,
  buildContextBlock,
  retrieveRelevantChunks,
} from "@/lib/rag";
import type {
  ChatCitationsEvent,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatMetaEvent,
  ChatTokenEvent,
  Citation,
} from "@/lib/api-types";
import { truncate } from "@/lib/utils";
import { chatRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";

const HISTORY_LIMIT = 12;

/**
 * POST /api/chat
 *
 * Retrieval-Augmented chat over the workspace's documents, streamed to the
 * browser as Server-Sent Events.
 *
 * Request:  { workspaceId, message, conversationId? }
 * Response: text/event-stream with events:
 *   - meta      { conversationId, title }        (first)
 *   - citations { citations: Citation[] }
 *   - token     { token }                        (repeated)
 *   - done      { messageId }                    (persisted assistant reply)
 *   - error     { message }                      (terminal, may follow tokens)
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = chatRequestSchema.parse(await readJson(req));
    await requireMembership(user.id, body.workspaceId);

    // Resolve or create the conversation (auto-created on the first message).
    const conversation = body.conversationId
      ? await findOwnedConversation(body.conversationId, user.id, body.workspaceId)
      : await prisma.conversation.create({
          data: {
            workspaceId: body.workspaceId,
            userId: user.id,
            title: truncate(body.message, 60),
          },
        });

    // Persist the user's message immediately.
    const userMessage = await prisma.message.create({
      data: { conversationId: conversation.id, role: "USER", content: body.message },
    });

    // Retrieval: embed the question, search pgvector, assemble context.
    const chunks = await retrieveRelevantChunks({
      workspaceId: body.workspaceId,
      query: body.message,
      topK: 6,
    });
    const contextBlock = buildContextBlock(chunks);
    const citations = buildCitations(chunks);

    // Short conversational history (excluding the message we just stored).
    const historyRows = await prisma.message.findMany({
      where: { conversationId: conversation.id, id: { not: userMessage.id } },
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
    });
    const history = historyRows.reverse().map((row) => ({
      role: row.role,
      content: row.content,
    }));

    const chatMessages = buildChatMessages({
      contextBlock,
      history,
      question: body.message,
    });

    const encoder = new TextEncoder();
    let assistantMessageId: string | null = null;
    let fullText = "";
    let persisted = false;

    const persistAssistantMessage = async (content: string, cites: Citation[]) => {
      if (persisted || !content.trim()) return;
      persisted = true;
      const saved = await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "ASSISTANT",
          content: content.trim(),
          citations: cites as unknown as Prisma.InputJsonValue,
        },
      });
      assistantMessageId = saved.id;
      // Bump updatedAt so the conversation list stays ordered by recency.
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() },
      });
    };

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        };

        send("meta", {
          conversationId: conversation.id,
          title: conversation.title,
        } satisfies ChatMetaEvent);
        send("citations", { citations } satisfies ChatCitationsEvent);

        try {
          for await (const token of streamChatCompletion(chatMessages, {
            retrievedSourceCount: chunks.length,
          })) {
            fullText += token;
            send("token", { token } satisfies ChatTokenEvent);
          }
          await persistAssistantMessage(fullText, citations);
          send("done", { messageId: assistantMessageId } satisfies ChatDoneEvent);
        } catch (streamError) {
          console.error("[chat] streaming failed:", streamError);
          // Persist whatever was generated so the user keeps partial answers.
          try {
            await persistAssistantMessage(fullText, citations);
          } catch (persistError) {
            console.error("[chat] failed to persist partial answer:", persistError);
          }
          send("error", {
            message:
              streamError instanceof Error
                ? streamError.message
                : "The answer stream failed",
          } satisfies ChatErrorEvent);
        } finally {
          controller.close();
        }
      },
      async cancel() {
        // Client disconnected mid-stream: keep the partial answer.
        try {
          await persistAssistantMessage(fullText, citations);
        } catch {
          /* best effort */
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

async function findOwnedConversation(
  conversationId: string,
  userId: string,
  workspaceId: string,
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
  });
  if (!conversation || conversation.userId !== userId) {
    throw new ApiError(404, "Conversation not found");
  }
  if (conversation.workspaceId !== workspaceId) {
    throw new ApiError(400, "Conversation does not belong to this workspace");
  }
  return conversation;
}
