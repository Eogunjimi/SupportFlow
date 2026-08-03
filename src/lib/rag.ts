import { embedTexts, type ChatMessage } from "./ai";
import { prisma } from "./prisma";
import type { Citation, MessageDto } from "./api-types";

/**
 * Retrieval-Augmented Generation primitives: pgvector similarity search,
 * context assembly, citation building and chat message construction.
 */

export interface RetrievedChunk {
  id: string;
  documentId: string;
  fileName: string;
  content: string;
  similarity: number;
}

/**
 * Cosine-similarity search over READY document chunks in a workspace.
 * Uses raw SQL because Prisma doesn't model pgvector's `vector` type.
 */
export async function retrieveRelevantChunks(params: {
  workspaceId: string;
  query: string;
  topK?: number;
  minSimilarity?: number;
}): Promise<RetrievedChunk[]> {
  const { workspaceId, query, topK = 6, minSimilarity = 0 } = params;
  const [queryEmbedding] = await embedTexts([query]);
  const vector = `[${queryEmbedding.map((n) => Number(n.toFixed(8))).join(",")}]`;

  const rows = await prisma.$queryRaw<RetrievedChunk[]>`
    SELECT
      dc."id"        AS "id",
      dc."documentId" AS "documentId",
      d."fileName"    AS "fileName",
      dc."content"    AS "content",
      1 - (dc."embedding" <=> ${vector}::vector) AS "similarity"
    FROM "DocumentChunk" dc
    INNER JOIN "Document" d ON d."id" = dc."documentId"
    WHERE d."workspaceId" = ${workspaceId}
      AND d."status" = 'READY'
      AND dc."embedding" IS NOT NULL
    ORDER BY dc."embedding" <=> ${vector}::vector ASC
    LIMIT ${topK}
  `;
  return rows.filter((row) => row.similarity >= minSimilarity);
}

export function buildContextBlock(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) {
    return "No relevant document excerpts were found in this workspace.";
  }
  return chunks
    .map(
      (chunk, i) =>
        `[Source ${i + 1}] — from "${chunk.fileName}" (similarity ${chunk.similarity.toFixed(2)})\n${chunk.content}`,
    )
    .join("\n\n---\n\n");
}

export function buildCitations(chunks: RetrievedChunk[]): Citation[] {
  return chunks.map((chunk, i) => ({
    index: i + 1,
    chunkId: chunk.id,
    documentId: chunk.documentId,
    fileName: chunk.fileName,
    similarity: Math.round(chunk.similarity * 1000) / 1000,
    snippet: chunk.content.length > 240 ? `${chunk.content.slice(0, 240)}…` : chunk.content,
  }));
}

export const RAG_SYSTEM_PROMPT = `You are SupportFlow AI, a precise support copilot. Answer the user's question using ONLY the context below, which contains excerpts from documents in the user's workspace.

Rules:
- Ground every factual claim in the provided context and cite it inline like [Source 1], [Source 2].
- If the context does not contain the answer, say so plainly and suggest what document might be missing. Never invent facts.
- Be concise and structured; use short paragraphs or bullet points when helpful.`;

export function buildChatMessages(params: {
  contextBlock: string;
  history: Pick<MessageDto, "role" | "content">[];
  question: string;
}): ChatMessage[] {
  const messages: ChatMessage[] = [
    { role: "system", content: `${RAG_SYSTEM_PROMPT}\n\nContext:\n${params.contextBlock}` },
  ];
  for (const msg of params.history) {
    if (msg.role === "USER") messages.push({ role: "user", content: msg.content });
    else if (msg.role === "ASSISTANT") messages.push({ role: "assistant", content: msg.content });
  }
  messages.push({ role: "user", content: params.question });
  return messages;
}
