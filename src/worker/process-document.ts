import pdfParse from "pdf-parse/lib/pdf-parse.js";

import { embedTexts } from "@/lib/ai";
import { chunkText } from "@/lib/chunking";
import { prisma } from "@/lib/prisma";
import { getObjectBuffer } from "@/lib/s3";

/**
 * Document ingestion pipeline (runs in the BullMQ worker):
 *
 *   1. Fetch the uploaded file from S3/R2
 *   2. Extract plain text (PDF / TXT / MD / CSV / JSON)
 *   3. Split into overlapping chunks
 *   4. Embed chunks in batches
 *   5. Persist chunks + embeddings (pgvector) and mark the document READY
 *
 * The job is idempotent: reprocessing replaces a document's chunks.
 */

const EMBED_BATCH_SIZE = 32;
const INSERT_BATCH_SIZE = 50;

export async function processDocument(documentId: string): Promise<void> {
  const document = await prisma.document.findUnique({ where: { id: documentId } });
  if (!document) {
    console.warn(`[worker] Document ${documentId} no longer exists — skipping`);
    return;
  }

  await prisma.document.update({
    where: { id: documentId },
    data: { status: "PROCESSING", error: null },
  });

  try {
    const buffer = await getObjectBuffer(document.storageKey);
    const text = await extractText(buffer, document.mimeType, document.fileName);
    if (!text.trim()) {
      throw new Error("No extractable text found in this file");
    }

    const chunks = chunkText(text);
    if (chunks.length === 0) {
      throw new Error("Document produced zero chunks");
    }

    // Idempotent reprocessing: drop previous chunks first.
    await prisma.documentChunk.deleteMany({ where: { documentId } });

    for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
      const batch = chunks.slice(i, i + EMBED_BATCH_SIZE);
      const embeddings = await embedTexts(batch.map((chunk) => chunk.content));
      if (embeddings.length !== batch.length) {
        throw new Error(
          `Embedding provider returned ${embeddings.length} vectors for ${batch.length} chunks`,
        );
      }

      for (let j = 0; j < batch.length; j += INSERT_BATCH_SIZE) {
        const inserts = batch.slice(j, j + INSERT_BATCH_SIZE).map((chunk, k) => {
          const vector = `[${embeddings[j + k].map((n) => Number(n.toFixed(8))).join(",")}]`;
          return prisma.$executeRaw`
            INSERT INTO "DocumentChunk"
              ("id", "documentId", "chunkIndex", "content", "tokenCount", "embedding", "createdAt")
            VALUES (
              ${crypto.randomUUID()},
              ${documentId},
              ${chunk.index},
              ${chunk.content},
              ${chunk.tokenCount},
              ${vector}::vector,
              NOW()
            )
          `;
        });
        await prisma.$transaction(inserts);
      }
    }

    await prisma.document.update({
      where: { id: documentId },
      data: { status: "READY", error: null },
    });
    console.log(`[worker] Document ${documentId} READY (${chunks.length} chunks)`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown processing error";
    await prisma.document.update({
      where: { id: documentId },
      data: { status: "FAILED", error: message },
    });
    throw error; // let BullMQ apply the configured retry policy
  }
}

async function extractText(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
): Promise<string> {
  if (mimeType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf")) {
    const result = await pdfParse(buffer);
    return result.text;
  }
  if (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    /\.(txt|md|csv|json)$/i.test(fileName)
  ) {
    return buffer.toString("utf8");
  }
  throw new Error(`Unsupported file type "${mimeType}"`);
}
