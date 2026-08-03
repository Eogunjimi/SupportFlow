"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type {
  Citation,
  ConversationDto,
  MessageDto,
} from "@/lib/api-types";

interface StreamState {
  conversationId: string | null;
  content: string;
  citations: Citation[];
}

/** Minimal SSE consumer over a fetch ReadableStream (EventSource can't POST). */
async function consumeSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: string, data: Record<string, unknown>) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const flushFrame = (frame: string) => {
    const event = /^event:\s*(.+)$/m.exec(frame)?.[1]?.trim();
    const dataLines = [...frame.matchAll(/^data:\s?(.*)$/gm)].map((m) => m[1]);
    if (!event || dataLines.length === 0) return;
    try {
      onEvent(event, JSON.parse(dataLines.join("\n")) as Record<string, unknown>);
    } catch {
      // ignore malformed frames
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary: number;
    while ((boundary = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      flushFrame(frame);
    }
  }
  if (buffer.trim()) flushFrame(buffer);
}

export function ChatPanel({ workspaceId }: { workspaceId: string }) {
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState<StreamState | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(
    async (select?: string | "latest") => {
      try {
        const res = await fetch(`/api/workspaces/${workspaceId}/conversations`, {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => ({}))) as {
          conversations?: ConversationDto[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? "Failed to load conversations");
        const list = data.conversations ?? [];
        setConversations(list);
        if (select === "latest") setActiveId(list[0]?.id ?? null);
        else if (typeof select === "string") setActiveId(select);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load conversations");
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    setMessages([]);
    setActiveId(null);
    setStreaming(null);
    setError(null);
    void loadConversations("latest");
  }, [loadConversations]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingMessages(true);
      try {
        const res = await fetch(`/api/conversations/${activeId}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as {
          conversation?: { messages: MessageDto[] };
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? "Failed to load messages");
        if (!cancelled) setMessages(data.conversation?.messages ?? []);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load messages");
        }
      } finally {
        if (!cancelled) setLoadingMessages(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streaming?.content, streaming]);

  async function sendMessage(): Promise<void> {
    const text = input.trim();
    if (!text || streaming) return;
    setInput("");
    setError(null);

    const optimistic: MessageDto = {
      id: `local-${Date.now()}`,
      role: "USER",
      content: text,
      citations: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((list) => [...list, optimistic]);
    setStreaming({ conversationId: activeId, content: "", citations: [] });

    let serverConversationId = activeId;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          message: text,
          ...(activeId ? { conversationId: activeId } : {}),
        }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Chat request failed (HTTP ${res.status})`);
      }

      await consumeSse(res.body, (event, data) => {
        if (event === "meta") {
          serverConversationId = data.conversationId as string;
          setStreaming((state) =>
            state ? { ...state, conversationId: serverConversationId } : state,
          );
        } else if (event === "citations") {
          setStreaming((state) =>
            state ? { ...state, citations: data.citations as Citation[] } : state,
          );
        } else if (event === "token") {
          setStreaming((state) =>
            state ? { ...state, content: state.content + (data.token as string) } : state,
          );
        } else if (event === "error") {
          setError(data.message as string);
        }
      });

      // Re-sync from the server (source of truth for ids / persisted reply).
      if (serverConversationId) {
        setActiveId(serverConversationId);
        const convRes = await fetch(`/api/conversations/${serverConversationId}`, {
          cache: "no-store",
        });
        const convData = (await convRes.json().catch(() => ({}))) as {
          conversation?: { messages: MessageDto[] };
        };
        if (convRes.ok && convData.conversation) {
          setMessages(convData.conversation.messages);
        }
      }
      void loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages((list) => list.filter((m) => m.id !== optimistic.id));
    } finally {
      setStreaming(null);
    }
  }

  async function deleteConversation(id: string): Promise<void> {
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Failed to delete conversation");
      return;
    }
    if (activeId === id) setActiveId(null);
    setConversations((list) => list.filter((c) => c.id !== id));
  }

  function startNewChat(): void {
    setActiveId(null);
    setMessages([]);
    setError(null);
  }

  return (
    <div className="flex h-full min-h-0">
      {/* Conversation list */}
      <aside className="hidden w-52 flex-col border-r border-slate-800/60 sm:flex">
        <div className="flex items-center justify-between border-b border-slate-800/60 px-3 py-3">
          <h2 className="text-sm font-semibold">Chats</h2>
          <button
            onClick={startNewChat}
            title="New chat"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-700 text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            +
          </button>
        </div>
        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto p-2">
          {conversations.length === 0 ? (
            <p className="px-2 py-4 text-center text-[11px] text-slate-600">
              No conversations yet
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((conversation) => (
                <li key={conversation.id} className="group relative">
                  <button
                    onClick={() => setActiveId(conversation.id)}
                    className={`w-full truncate rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      conversation.id === activeId
                        ? "bg-indigo-500/15 text-indigo-200"
                        : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                    }`}
                    title={conversation.title}
                  >
                    {conversation.title}
                  </button>
                  <button
                    onClick={() => void deleteConversation(conversation.id)}
                    title="Delete conversation"
                    className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 rounded p-1 text-slate-500 hover:text-red-300 group-hover:block"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Chat area */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-slate-800/60 px-4 py-3">
          <h2 className="truncate text-sm font-semibold">
            {activeId
              ? (conversations.find((c) => c.id === activeId)?.title ?? "Chat")
              : "New chat"}
          </h2>
          <button
            onClick={startNewChat}
            className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-500 hover:text-white sm:hidden"
          >
            New
          </button>
        </div>

        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {error ? (
            <p className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          ) : null}

          {loadingMessages ? (
            <p className="py-10 text-center text-xs text-slate-500">Loading messages…</p>
          ) : messages.length === 0 && !streaming ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="text-sm font-medium text-slate-300">
                Ask anything about your documents
              </p>
              <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-500">
                Answers are retrieved from the workspace knowledge base, cite their
                sources, and stream in real time.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((message) => (
                <MessageBubble key={message.id} message={message} />
              ))}
              {streaming ? (
                <StreamingBubble content={streaming.content} citations={streaming.citations} />
              ) : null}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        <div className="border-t border-slate-800/60 p-3">
          <div className="flex items-end gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              rows={2}
              placeholder="Ask a question… (Enter to send, Shift+Enter for newline)"
              className="scroll-slim max-h-40 min-w-0 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-600 focus:border-indigo-400"
            />
            <button
              onClick={() => void sendMessage()}
              disabled={!input.trim() || streaming !== null}
              className="rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function MessageBubble({ message }: { message: MessageDto }) {
  const isUser = message.role === "USER";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
          isUser
            ? "bg-indigo-500 text-white"
            : "border border-slate-800 bg-slate-900/70 text-slate-200"
        }`}
      >
        <p className="whitespace-pre-wrap">{message.content}</p>
        {!isUser && message.citations && message.citations.length > 0 ? (
          <CitationRow citations={message.citations} />
        ) : null}
      </div>
    </div>
  );
}

function StreamingBubble({
  content,
  citations,
}: {
  content: string;
  citations: Citation[];
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-2.5 text-sm leading-relaxed text-slate-200">
        {content ? (
          <p className="whitespace-pre-wrap">{content}</p>
        ) : (
          <div className="flex gap-1.5 py-1" aria-label="Thinking">
            <span className="sf-typing-dot h-1.5 w-1.5 rounded-full bg-slate-400" />
            <span className="sf-typing-dot h-1.5 w-1.5 rounded-full bg-slate-400" />
            <span className="sf-typing-dot h-1.5 w-1.5 rounded-full bg-slate-400" />
          </div>
        )}
        {citations.length > 0 ? <CitationRow citations={citations} /> : null}
      </div>
    </div>
  );
}

function CitationRow({ citations }: { citations: Citation[] }) {
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-700/50 pt-2">
      {citations.map((citation) => (
        <span
          key={`${citation.chunkId}-${citation.index}`}
          title={citation.snippet}
          className="inline-flex items-center gap-1 rounded-full border border-indigo-400/30 bg-indigo-400/10 px-2 py-0.5 text-[10px] font-medium text-indigo-300"
        >
          <span className="font-semibold">[{citation.index}]</span>
          <span className="max-w-32 truncate">{citation.fileName}</span>
        </span>
      ))}
    </div>
  );
}
