"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";

import type { DocumentDto, DocumentStatusDto } from "@/lib/api-types";
import { formatBytes } from "@/lib/utils";

const ACTIVE_STATUSES: ReadonlySet<DocumentStatusDto> = new Set([
  "UPLOADING",
  "QUEUED",
  "PROCESSING",
]);

const ACCEPT_EXTENSIONS = ".pdf,.txt,.md,.csv,.json";

/** Browser MIME sniffing is unreliable for .md/.csv — fall back to extension. */
function mimeForFile(file: File): string | null {
  const byExtension: Record<string, string> = {
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    csv: "text/csv",
    json: "application/json",
  };
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const extensionMime = byExtension[extension];
  if (extensionMime) return extensionMime;
  return file.type || null;
}

export function DocumentsPanel({ workspaceId }: { workspaceId: string }) {
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadQueue, setUploadQueue] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/documents`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        documents?: DocumentDto[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Failed to load documents");
      setDocuments(data.documents ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load documents");
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    setLoading(true);
    setDocuments([]);
    void load();
  }, [load]);

  // Poll for status transitions while anything is being ingested.
  const hasActive = documents.some((doc) => ACTIVE_STATUSES.has(doc.status));
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [hasActive, load]);

  /** Presign → PUT directly to S3/R2 → mark complete (enqueues worker job). */
  async function uploadFile(file: File): Promise<void> {
    const contentType = mimeForFile(file);
    if (!contentType) {
      throw new Error(`"${file.name}": unsupported file type (pdf, txt, md, csv, json)`);
    }

    const presignRes = await fetch(`/api/workspaces/${workspaceId}/documents/presign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType,
        sizeBytes: file.size,
      }),
    });
    const presign = (await presignRes.json().catch(() => ({}))) as {
      document?: { id: string };
      upload?: { url: string; headers: Record<string, string> };
      error?: string;
    };
    if (!presignRes.ok || !presign.document || !presign.upload) {
      throw new Error(presign.error ?? `Failed to start upload for "${file.name}"`);
    }

    const putRes = await fetch(presign.upload.url, {
      method: "PUT",
      headers: presign.upload.headers,
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`"${file.name}": storage upload failed (HTTP ${putRes.status})`);
    }

    const completeRes = await fetch(`/api/documents/${presign.document.id}/complete`, {
      method: "POST",
    });
    const complete = (await completeRes.json().catch(() => ({}))) as { error?: string };
    if (!completeRes.ok) {
      throw new Error(complete.error ?? `Failed to queue "${file.name}" for processing`);
    }
  }

  async function handleFiles(files: FileList | File[]): Promise<void> {
    const list = Array.from(files);
    if (list.length === 0) return;
    setError(null);
    setUploadQueue((queue) => [...queue, ...list.map((f) => f.name)]);
    for (const file of list) {
      try {
        await uploadFile(file);
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setUploadQueue((queue) => queue.filter((name) => name !== file.name));
      }
    }
  }

  async function removeDocument(id: string): Promise<void> {
    if (!window.confirm("Delete this document and all of its indexed chunks?")) return;
    const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Delete failed");
    }
    await load();
  }

  function onDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragOver(false);
    void handleFiles(event.dataTransfer.files);
  }

  return (
    <div
      className={`flex h-full min-h-0 flex-col transition ${
        dragOver ? "bg-indigo-500/5" : ""
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <div className="flex items-center justify-between border-b border-slate-800/60 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Knowledge base</h2>
          <p className="text-[11px] text-slate-500">
            {documents.length} document{documents.length === 1 ? "" : "s"} · pdf, txt, md,
            csv, json
          </p>
        </div>
        <button
          onClick={() => inputRef.current?.click()}
          className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
        >
          Upload
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_EXTENSIONS}
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto p-3">
        {error ? (
          <p className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        ) : null}

        {uploadQueue.map((name) => (
          <div
            key={name}
            className="mb-2 flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-400" />
            <span className="truncate text-xs text-slate-300">{name}</span>
            <span className="ml-auto text-[10px] uppercase tracking-wide text-slate-500">
              uploading…
            </span>
          </div>
        ))}

        {loading ? (
          <p className="px-2 py-6 text-center text-xs text-slate-500">Loading documents…</p>
        ) : documents.length === 0 && uploadQueue.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="rounded-2xl border border-dashed border-slate-700 p-8">
              <p className="text-sm font-medium text-slate-300">
                Drop files here, or hit Upload
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                Files are sent straight to storage with a presigned URL, then a worker
                extracts, chunks and embeds them for retrieval.
              </p>
            </div>
          </div>
        ) : (
          <ul className="space-y-2">
            {documents.map((doc) => (
              <DocumentRow key={doc.id} doc={doc} onDelete={removeDocument} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DocumentRow({
  doc,
  onDelete,
}: {
  doc: DocumentDto;
  onDelete: (id: string) => void;
}) {
  return (
    <li className="group rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-slate-200" title={doc.fileName}>
            {doc.fileName}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {formatBytes(doc.sizeBytes)}
            {doc.status === "READY" ? ` · ${doc.chunkCount} chunks` : ""}
          </p>
        </div>
        <StatusBadge status={doc.status} />
        <button
          onClick={() => onDelete(doc.id)}
          title="Delete document"
          className="rounded-lg p-1.5 text-slate-500 opacity-0 transition hover:bg-slate-800 hover:text-red-300 group-hover:opacity-100"
        >
          <TrashIcon />
        </button>
      </div>
      {doc.status === "FAILED" && doc.error ? (
        <p className="mt-2 rounded-lg border border-red-500/20 bg-red-500/5 px-2 py-1 text-[11px] text-red-300">
          {doc.error}
        </p>
      ) : null}
    </li>
  );
}

function StatusBadge({ status }: { status: DocumentStatusDto }) {
  const styles: Record<DocumentStatusDto, string> = {
    UPLOADING: "border-slate-600 text-slate-400",
    QUEUED: "border-amber-500/40 text-amber-300",
    PROCESSING: "border-sky-500/40 text-sky-300",
    READY: "border-emerald-500/40 text-emerald-300",
    FAILED: "border-red-500/40 text-red-300",
  };
  const pulse = status === "PROCESSING" || status === "QUEUED";
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${styles[status]} ${pulse ? "animate-pulse" : ""}`}
    >
      {status.toLowerCase()}
    </span>
  );
}

function TrashIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}
