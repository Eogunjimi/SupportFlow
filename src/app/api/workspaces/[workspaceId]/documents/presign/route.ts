import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { ApiError, handleRouteError, readJson } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { createPresignedUploadUrl } from "@/lib/s3";
import { presignDocumentSchema } from "@/lib/validation";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ workspaceId: string }> };

/**
 * POST /api/workspaces/:workspaceId/documents/presign
 *
 * Starts a direct-to-storage upload:
 *   1. Validates the request + creates a Document row in status UPLOADING
 *   2. Returns a presigned S3 PUT URL the browser uploads the file to
 *   3. Client then calls POST /api/documents/:id/complete to enqueue indexing
 */
export async function POST(req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { workspaceId } = await ctx.params;
    await requireMembership(user.id, workspaceId);

    const body = presignDocumentSchema.parse(await readJson(req));
    const env = getEnv();
    if (body.sizeBytes > env.MAX_UPLOAD_BYTES) {
      throw new ApiError(
        413,
        `File too large: ${body.sizeBytes} bytes exceeds the ${env.MAX_UPLOAD_BYTES} byte limit`,
      );
    }

    const documentId = crypto.randomUUID();
    const safeFileName = body.fileName.replace(/[^\w.\- ]+/g, "_").trim() || "file";
    const storageKey = `workspaces/${workspaceId}/documents/${documentId}/${safeFileName}`;

    const document = await prisma.document.create({
      data: {
        id: documentId,
        workspaceId,
        uploadedById: user.id,
        fileName: body.fileName,
        mimeType: body.contentType,
        sizeBytes: body.sizeBytes,
        storageKey,
        status: "UPLOADING",
      },
    });

    const upload = await createPresignedUploadUrl({
      key: storageKey,
      contentType: body.contentType,
    });

    return NextResponse.json(
      {
        document: {
          id: document.id,
          fileName: document.fileName,
          status: document.status,
        },
        upload,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
