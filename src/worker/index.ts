import "../lib/load-env";
import { Worker, type Job } from "bullmq";

import { DOCUMENT_PROCESSING_QUEUE, type DocumentJobData } from "@/lib/queue";
import { redisConnectionOptions } from "@/lib/redis";
import { getPrisma } from "@/lib/prisma";
import { processDocument } from "./process-document";

/**
 * BullMQ worker entrypoint. Run with:
 *   npm run worker        (production)
 *   npm run worker:dev    (watch mode)
 */

const worker = new Worker<DocumentJobData>(
  DOCUMENT_PROCESSING_QUEUE,
  async (job: Job<DocumentJobData>) => {
    await processDocument(job.data.documentId);
  },
  {
    connection: redisConnectionOptions(),
    concurrency: 3,
  },
);

worker.on("completed", (job) => {
  console.log(`[worker] job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
  console.error(`[worker] job ${job?.id ?? "?"} failed:`, error.message);
});

worker.on("error", (error) => {
  console.error("[worker] queue error:", error);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[worker] received ${signal}, shutting down…`);
  await worker.close();
  await getPrisma().$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.log(`[worker] listening on queue "${DOCUMENT_PROCESSING_QUEUE}"`);
