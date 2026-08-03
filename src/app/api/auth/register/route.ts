import { NextResponse } from "next/server";

import { hashPassword, setSessionCookie } from "@/lib/auth";
import { ApiError, handleRouteError, readJson } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { randomSuffix, slugify } from "@/lib/utils";
import { registerSchema } from "@/lib/validation";

export const runtime = "nodejs";

/**
 * POST /api/auth/register
 * Creates the user plus their first workspace (and an OWNER membership),
 * then signs them in.
 */
export async function POST(req: Request) {
  try {
    const body = registerSchema.parse(await readJson(req));
    const email = body.email.toLowerCase().trim();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ApiError(409, "An account with this email already exists");
    }

    const passwordHash = await hashPassword(body.password);
    const name = body.name?.trim() || null;
    const workspaceName =
      body.workspaceName?.trim() || (name ? `${name}'s Workspace` : "My Workspace");
    const slugBase = slugify(workspaceName) || "workspace";

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { email, name, passwordHash },
      });
      const workspace = await tx.workspace.create({
        data: { name: workspaceName, slug: `${slugBase}-${randomSuffix()}` },
      });
      await tx.workspaceMember.create({
        data: { userId: created.id, workspaceId: workspace.id, role: "OWNER" },
      });
      return created;
    });

    await setSessionCookie(user.id);
    return NextResponse.json(
      { user: { id: user.id, email: user.email, name: user.name } },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
