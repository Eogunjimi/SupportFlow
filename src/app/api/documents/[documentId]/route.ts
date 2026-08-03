import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { toDocumentDto } from "@/lib/serializers";
import { deleteObject } from "@/lib/s3";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ documentId: string }> };

async function loadAuthorizedDocument(documentId: string, userId: string) {
  const document = await prisma.document.findUnique({ where: { id: documentId } });
  if (!document) throw new ApiError(404, "Document not found");
  const member = await requireMembership(userId, document.workspaceId);
  return { document, member };
}

/** GET /api/documents/:documentId */
export async function GET(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { documentId } = await ctx.params;
    await loadAuthorizedDocument(documentId, user.id);

    const document = await prisma.document.findUniqueOrThrow({
      where: { id: documentId },
      include: { _count: { select: { chunks: true } } },
    });
    return NextResponse.json({ document: toDocumentDto(document) });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** DELETE /api/documents/:documentId — removes the row and the stored file. */
export async function DELETE(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { documentId } = await ctx.params;
    const { document, member } = await loadAuthorizedDocument(documentId, user.id);

    const canDelete =
      member.role === "OWNER" || member.role === "ADMIN" || document.uploadedById === user.id;
    if (!canDelete) {
      throw new ApiError(403, "You don't have permission to delete this document");
    }

    await prisma.document.delete({ where: { id: documentId } });
    try {
      await deleteObject(document.storageKey);
    } catch (storageError) {
      console.warn("[documents] Failed to delete storage object:", storageError);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
