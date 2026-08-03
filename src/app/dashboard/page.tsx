import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toWorkspaceDto } from "@/lib/serializers";

import { DashboardClient } from "./dashboard-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard — SupportFlow AI" };

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const memberships = await prisma.workspaceMember.findMany({
    where: { userId: user.id },
    include: { workspace: true },
    orderBy: { createdAt: "asc" },
  });

  return (
    <DashboardClient
      user={{ id: user.id, email: user.email, name: user.name }}
      initialWorkspaces={memberships.map(toWorkspaceDto)}
    />
  );
}
