import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { enqueueDocumentProcessing } from "@/lib/queue";
import { objectExists } from "@/lib/s3";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ documentId: string }> };

/**
 * POST /api/documents/:documentId/complete
 *
 * Called by the client after the presigned PUT to storage succeeds. Verifies
 * the object landed in the bucket, then enqueues the processing job (text
 * extraction → chunking → embeddings) on the BullMQ worker.
 */
export async function POST(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { documentId } = await ctx.params;

    const document = await prisma.document.findUnique({ where: { id: documentId } });
    if (!document) throw new ApiError(404, "Document not found");
    await requireMembership(user.id, document.workspaceId);

    if (document.status === "READY" || document.status === "PROCESSING") {
      return NextResponse.json({ document: { id: document.id, status: document.status } });
    }

    const uploaded = await objectExists(document.storageKey);
    if (!uploaded) {
      throw new ApiError(
        422,
        "File not found in storage yet — the upload may have failed. Please retry the upload.",
      );
    }

    await prisma.document.update({
      where: { id: documentId },
      data: { status: "QUEUED", error: null },
    });
    await enqueueDocumentProcessing(documentId);

    return NextResponse.json({ document: { id: document.id, status: "QUEUED" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
