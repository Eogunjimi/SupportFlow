import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { handleRouteError, readJson } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { toWorkspaceDto } from "@/lib/serializers";
import { randomSuffix, slugify } from "@/lib/utils";
import { createWorkspaceSchema } from "@/lib/validation";

export const runtime = "nodejs";

/** GET /api/workspaces — workspaces the current user belongs to. */
export async function GET() {
  try {
    const user = await requireUser();
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: user.id },
      include: { workspace: true },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json({ workspaces: memberships.map(toWorkspaceDto) });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** POST /api/workspaces — create a workspace; the creator becomes its OWNER. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = createWorkspaceSchema.parse(await readJson(req));
    const name = body.name.trim();
    const slugBase = slugify(name) || "workspace";

    const member = await prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: { name, slug: `${slugBase}-${randomSuffix()}` },
      });
      return tx.workspaceMember.create({
        data: { userId: user.id, workspaceId: workspace.id, role: "OWNER" },
        include: { workspace: true },
      });
    });

    return NextResponse.json({ workspace: toWorkspaceDto(member) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
