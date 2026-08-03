import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { handleRouteError, readJson } from "@/lib/http";
import { requireMembership } from "@/lib/membership";
import { prisma } from "@/lib/prisma";
import { updateWorkspaceSchema } from "@/lib/validation";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ workspaceId: string }> };

/** GET /api/workspaces/:workspaceId — workspace details + role + usage counts. */
export async function GET(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { workspaceId } = await ctx.params;
    const member = await requireMembership(user.id, workspaceId);

    const [documentCount, conversationCount, memberCount] = await Promise.all([
      prisma.document.count({ where: { workspaceId } }),
      prisma.conversation.count({ where: { workspaceId, userId: user.id } }),
      prisma.workspaceMember.count({ where: { workspaceId } }),
    ]);

    return NextResponse.json({
      workspace: {
        id: member.workspace.id,
        name: member.workspace.name,
        slug: member.workspace.slug,
        role: member.role,
        documentCount,
        conversationCount,
        memberCount,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** PATCH /api/workspaces/:workspaceId — rename (OWNER/ADMIN). */
export async function PATCH(req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { workspaceId } = await ctx.params;
    await requireMembership(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const body = updateWorkspaceSchema.parse(await readJson(req));
    const workspace = await prisma.workspace.update({
      where: { id: workspaceId },
      data: { name: body.name.trim() },
    });
    return NextResponse.json({ workspace });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** DELETE /api/workspaces/:workspaceId — delete workspace + data (OWNER only). */
export async function DELETE(_req: Request, ctx: RouteContext) {
  try {
    const user = await requireUser();
    const { workspaceId } = await ctx.params;
    await requireMembership(user.id, workspaceId, ["OWNER"]);

    // Rows cascade in the DB; storage objects are removed best-effort.
    const documents = await prisma.document.findMany({
      where: { workspaceId },
      select: { storageKey: true },
    });
    await prisma.workspace.delete({ where: { id: workspaceId } });

    try {
      const { deleteObject } = await import("@/lib/s3");
      await Promise.allSettled(documents.map((d) => deleteObject(d.storageKey)));
    } catch (storageError) {
      console.warn("[workspaces] Storage cleanup failed:", storageError);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
