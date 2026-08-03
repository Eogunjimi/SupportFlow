import { Queue } from "bullmq";

import { redisConnectionOptions } from "./redis";

export const DOCUMENT_PROCESSING_QUEUE = "document-processing";

export interface DocumentJobData {
  documentId: string;
}

let queue: Queue<DocumentJobData> | null = null;

/** Lazily-created BullMQ producer for document processing jobs. */
export function getDocumentQueue(): Queue<DocumentJobData> {
  if (!queue) {
    queue = new Queue<DocumentJobData>(DOCUMENT_PROCESSING_QUEUE, {
      connection: redisConnectionOptions(),
    });
  }
  return queue;
}

export async function enqueueDocumentProcessing(documentId: string): Promise<void> {
  await getDocumentQueue().add(
    "process-document",
    { documentId },
    {
      jobId: documentId, // dedupe: one active job per document
      attempts: 3,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  );
}
