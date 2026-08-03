"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { UserDto, WorkspaceDto } from "@/lib/api-types";

import { ChatPanel } from "./chat-panel";
import { DocumentsPanel } from "./documents-panel";

interface DashboardClientProps {
  user: UserDto;
  initialWorkspaces: WorkspaceDto[];
}

export function DashboardClient({ user, initialWorkspaces }: DashboardClientProps) {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<WorkspaceDto[]>(initialWorkspaces);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    initialWorkspaces[0]?.id ?? null,
  );
  const [showCreate, setShowCreate] = useState(false);

  const refreshWorkspaces = useCallback(async () => {
    const res = await fetch("/api/workspaces", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { workspaces: WorkspaceDto[] };
    setWorkspaces(data.workspaces);
    setActiveWorkspaceId((current) => current ?? data.workspaces[0]?.id ?? null);
  }, []);

  // The user may land here with zero workspaces (e.g. after deletion).
  useEffect(() => {
    if (workspaces.length === 0) setShowCreate(true);
  }, [workspaces.length]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  return (
    <div className="flex h-screen flex-col">
      {/* Top bar */}
      <header className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500 text-sm font-bold text-white">
              S
            </div>
            <span className="hidden text-sm font-semibold tracking-tight sm:inline">
              SupportFlow AI
            </span>
          </div>
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeId={activeWorkspaceId}
            onSelect={setActiveWorkspaceId}
            showCreate={showCreate}
            setShowCreate={setShowCreate}
            onCreated={(workspace) => {
              setWorkspaces((list) => [...list, workspace]);
              setActiveWorkspaceId(workspace.id);
            }}
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-xs font-medium text-slate-200">{user.name ?? user.email}</p>
            <p className="text-[11px] text-slate-500">{user.email}</p>
          </div>
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold uppercase">
            {(user.name ?? user.email).slice(0, 1)}
          </div>
          <button
            onClick={logout}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            Log out
          </button>
        </div>
      </header>

      {/* Main */}
      {activeWorkspaceId ? (
        <main className="grid min-h-0 flex-1 lg:grid-cols-[400px_1fr]">
          <div className="min-h-0 border-b border-slate-800 lg:border-b-0 lg:border-r">
            <DocumentsPanel workspaceId={activeWorkspaceId} />
          </div>
          <div className="min-h-0">
            <ChatPanel workspaceId={activeWorkspaceId} />
          </div>
        </main>
      ) : (
        <main className="flex flex-1 items-center justify-center px-6">
          <div className="max-w-sm text-center">
            <h2 className="text-lg font-semibold">No workspace yet</h2>
            <p className="mt-2 text-sm text-slate-400">
              Create a workspace to start uploading documents and chatting with your
              knowledge base.
            </p>
            <button
              onClick={() => setShowCreate(true)}
              className="mt-5 rounded-lg bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400"
            >
              Create workspace
            </button>
          </div>
        </main>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Workspace switcher (dropdown + inline create form)
// ---------------------------------------------------------------------------

function WorkspaceSwitcher({
  workspaces,
  activeId,
  onSelect,
  showCreate,
  setShowCreate,
  onCreated,
}: {
  workspaces: WorkspaceDto[];
  activeId: string | null;
  onSelect: (id: string) => void;
  showCreate: boolean;
  setShowCreate: (show: boolean) => void;
  onCreated: (workspace: WorkspaceDto) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        workspace?: WorkspaceDto;
        error?: string;
      };
      if (!res.ok || !data.workspace) {
        throw new Error(data.error ?? "Failed to create workspace");
      }
      onCreated(data.workspace);
      setName("");
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create workspace");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex items-center gap-2">
      {workspaces.length > 0 && (
        <select
          value={activeId ?? ""}
          onChange={(e) => onSelect(e.target.value)}
          className="max-w-44 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm outline-none transition focus:border-indigo-400"
          aria-label="Active workspace"
        >
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </select>
      )}
      <button
        onClick={() => setShowCreate(!showCreate)}
        title="New workspace"
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 text-slate-300 transition hover:border-slate-500 hover:text-white"
      >
        +
      </button>

      {showCreate ? (
        <form
          onSubmit={createWorkspace}
          className="absolute left-0 top-full z-20 mt-2 w-72 rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-xl"
        >
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-slate-400">
              New workspace name
            </span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Support"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none transition focus:border-indigo-400"
            />
          </label>
          {error ? <p className="mt-2 text-xs text-red-300">{error}</p> : null}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-60"
            >
              {busy ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
