import type { Role, Workspace, WorkspaceMember } from "@prisma/client";

import { prisma } from "./prisma";
import { ApiError } from "./http";

export type MembershipWithWorkspace = WorkspaceMember & { workspace: Workspace };

/**
 * Asserts that `userId` is a member of `workspaceId` (optionally restricted to
 * specific roles) and returns the membership including the workspace.
 *
 * Throws 404 (not 403) when there is no membership at all, so we don't leak
 * the existence of workspaces the user cannot see.
 */
export async function requireMembership(
  userId: string,
  workspaceId: string,
  roles?: Role[],
): Promise<MembershipWithWorkspace> {
  const member = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId, workspaceId } },
    include: { workspace: true },
  });
  if (!member) throw new ApiError(404, "Workspace not found");
  if (roles && !roles.includes(member.role)) {
    throw new ApiError(403, "You don't have permission to perform this action in this workspace");
  }
  return member;
}
