import OpenAI from "openai";

import { getEnv } from "./env";

/**
 * LLM + embeddings access.
 *
 * - Works against any OpenAI-compatible API (OPENAI_BASE_URL).
 * - When no API key is configured (or SUPPORTFLOW_MOCK_AI=true), a deterministic
 *   local mock is used so the full pipeline — embeddings, vector search, SSE
 *   streaming — is exercisable without external calls or cost.
 */

export const EMBEDDING_DIMENSIONS = 1536; // matches DocumentChunk.embedding (pgvector column)

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

let client: OpenAI | null = null;

function getClient(): OpenAI {
  const env = getEnv();
  if (!env.OPENAI_API_KEY) {
    throw new Error(
      "OPENAI_API_KEY is not configured. Set SUPPORTFLOW_MOCK_AI=true to run without an LLM provider.",
    );
  }
  if (!client) {
    client = new OpenAI({ apiKey: env.OPENAI_API_KEY, baseURL: env.OPENAI_BASE_URL });
  }
  return client;
}

export function isMockAiEnabled(): boolean {
  try {
    const env = getEnv();
    return env.SUPPORTFLOW_MOCK_AI === "true" || !env.OPENAI_API_KEY;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Embeddings
// ---------------------------------------------------------------------------

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (isMockAiEnabled()) return texts.map(mockEmbedding);

  const env = getEnv();
  const response = await getClient().embeddings.create({
    model: env.EMBEDDING_MODEL,
    input: texts,
  });
  return [...response.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

/** Deterministic pseudo-embedding for mock mode (NOT semantically meaningful). */
function mockEmbedding(text: string): number[] {
  let seed = 2166136261;
  for (const ch of text) {
    seed ^= ch.codePointAt(0) ?? 0;
    seed = Math.imul(seed, 16777619);
  }
  const vector = new Array<number>(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    vector[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

// ---------------------------------------------------------------------------
// Chat completions (streaming)
// ---------------------------------------------------------------------------

export async function* streamChatCompletion(
  messages: ChatMessage[],
  opts?: { retrievedSourceCount?: number },
): AsyncGenerator<string> {
  if (isMockAiEnabled()) {
    yield* mockChatStream(messages, opts?.retrievedSourceCount ?? 0);
    return;
  }

  const env = getEnv();
  const stream = await getClient().chat.completions.create({
    model: env.CHAT_MODEL,
    messages,
    temperature: 0.2,
    stream: true,
  });
  for await (const part of stream) {
    const delta = part.choices[0]?.delta?.content;
    if (delta) yield delta;
  }
}

/** Word-by-word canned answer so the SSE pipeline can be demoed offline. */
async function* mockChatStream(messages: ChatMessage[], sourceCount: number): AsyncGenerator<string> {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "your question";
  const answer =
    `Mock mode: this is a locally generated answer (set OPENAI_API_KEY and SUPPORTFLOW_MOCK_AI=false ` +
    `for real LLM responses). I searched the workspace knowledge base and found ${sourceCount} ` +
    `relevant document excerpt${sourceCount === 1 ? "" : "s"} for "${truncateForMock(lastUser)}". ` +
    (sourceCount > 0
      ? `In a live deployment I would synthesize an answer grounded in those excerpts and cite them ` +
        `inline like [Source 1]. The retrieval, citation, and streaming pipeline is fully functional — ` +
        `only the language model is mocked.`
      : `No documents have been ingested into this workspace yet — upload one (PDF/TXT/MD/CSV/JSON) ` +
        `and I'll ground answers in it.`);
  for (const word of answer.split(" ")) {
    yield `${word} `;
    await sleep(18);
  }
}

function truncateForMock(text: string): string {
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
