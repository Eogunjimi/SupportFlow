# SupportFlow AI

An MVP multi-tenant SaaS support copilot: upload documents into a workspace
knowledge base and chat with them through a RAG (Retrieval-Augmented
Generation) pipeline — answers are grounded in your documents, cite their
sources, and stream token-by-token over Server-Sent Events.

## Stack

| Layer      | Tech                                                            |
| ---------- | --------------------------------------------------------------- |
| App        | Next.js 15 (App Router) + React 19 + TypeScript (strict)         |
| Database   | Postgres 16 + **pgvector** (Prisma 6 ORM)                        |
| Queue      | Redis + **BullMQ** worker (document ingestion)                   |
| Storage    | S3-compatible (AWS S3 / Cloudflare R2 / MinIO) — presigned PUTs  |
| AI         | OpenAI-compatible chat + embeddings (deterministic offline mock) |
| Streaming  | SSE (`text/event-stream`) with custom client parser              |

## Architecture

```
Browser                     Next.js (App Router)                  Infra
─────────────────────────────────────────────────────────────────────────────
  │ upload file               │                                       │
  │───── 1. POST presign ─────▶ creates Document row + presigned URL ─┼─▶ S3/R2
  │───── 2. PUT file ─────────────────────────────────────────────────▶ bucket
  │───── 3. POST complete ────▶ enqueues BullMQ job ──────────────────▶ Redis
  │                                                           ┌───────┴──────┐
  │                     Worker (npm run worker) ◀────────────▶│ BullMQ queue │
  │                     download → extract text → chunk       └──────────────┘
  │                     → embed → store vectors ──▶ Postgres + pgvector
  │
  │ chat question             │                                       │
  │───── POST /api/chat ──────▶ embed question → vector search ───────▶
  │◀──── SSE: meta/citations/ → build RAG prompt → LLM (stream) ─────▶ OpenAI
  │      token…/done          persist messages
```

- **Auth** — email/password (bcrypt) + signed JWT in an httpOnly cookie
  (`jose`). Edge middleware gates `/dashboard`; every API route re-validates
  the session and workspace membership server-side.
- **RAG** — `text-embedding-3-small` embeddings (1536 dims) stored in a
  pgvector `vector(1536)` column with an HNSW index; cosine (`<=>`) top-K
  retrieval scoped per workspace; citations derived from retrieved chunks.
- **Mock mode** — without `OPENAI_API_KEY`, embeddings and chat are mocked
  deterministically so the entire pipeline (SSE, retrieval, citations) runs
  with zero external calls and zero cost.

## Quickstart

Prereqs: Node 20+, Docker (for infra), npm.

```bash
# 1. Start Postgres+pgvector, Redis, MinIO (creates the "supportflow" bucket)
docker compose up -d

# 2. Configure environment
cp .env.example .env            # works out of the box with the compose stack

# 3. Install deps, generate the Prisma client, apply migrations
npm install
npm run db:generate
npm run db:migrate

# 4. Run the app and the worker (two terminals)
npm run dev                     # http://localhost:3000
npm run worker:dev              # document ingestion worker
```

Then register at http://localhost:3000/register — a default workspace is
created for you. Upload a PDF/markdown/text file, wait for its status to turn
**ready**, and ask questions in the chat panel.

> **Mock AI:** with the example `.env` (`OPENAI_API_KEY=""`), chat answers are
> canned but the full ingest → embed → vector-search → SSE flow is real. Set a
> key + `SUPPORTFLOW_MOCK_AI=false` for genuine LLM answers. Any
> OpenAI-compatible endpoint works via `OPENAI_BASE_URL` (Ollama, OpenRouter,
> vLLM…). Cloudflare R2: set `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`,
> `S3_FORCE_PATH_STYLE=false`.

## API reference

All routes require the `sf_session` auth cookie unless noted. Errors are JSON:
`{ "error": "message" }`.

| Method | Path                                             | Description |
| ------ | ------------------------------------------------ | ----------- |
| POST   | `/api/auth/register`                             | Create user + first workspace (OWNER), sets session cookie |
| POST   | `/api/auth/login`                                | Log in, sets session cookie |
| POST   | `/api/auth/logout`                               | Clear the session cookie |
| GET    | `/api/auth/me`                                   | Current user + workspaces (`user` may be `null`) |
| GET    | `/api/workspaces`                                | List workspaces you belong to |
| POST   | `/api/workspaces`                                | Create a workspace `{ name }` |
| GET    | `/api/workspaces/:id`                            | Workspace detail + role + counts |
| PATCH  | `/api/workspaces/:id`                            | Rename (OWNER/ADMIN) |
| DELETE | `/api/workspaces/:id`                            | Delete workspace + data (OWNER) |
| GET    | `/api/workspaces/:id/documents`                  | List documents with status + chunk counts |
| POST   | `/api/workspaces/:id/documents/presign`          | `{ fileName, contentType, sizeBytes }` → `{ document, upload: { url, headers } }` |
| GET    | `/api/documents/:id`                             | Document detail |
| DELETE | `/api/documents/:id`                             | Delete document (uploader or OWNER/ADMIN) |
| POST   | `/api/documents/:id/complete`                    | Verify upload landed in storage; enqueue indexing job |
| GET    | `/api/workspaces/:id/conversations`              | List your conversations in a workspace |
| POST   | `/api/conversations`                             | Create a conversation `{ workspaceId, title? }` |
| GET    | `/api/conversations/:id`                         | Conversation with full message history |
| DELETE | `/api/conversations/:id`                         | Delete conversation (owner only) |
| POST   | `/api/chat`                                      | **SSE stream** — `{ workspaceId, message, conversationId? }` |

### Upload flow

1. `POST /api/workspaces/:id/documents/presign` — returns a presigned S3 PUT
   URL (5 min expiry) and a document id.
2. `PUT <presigned-url>` straight from the browser with the returned headers —
   the file never touches the Next.js server.
3. `POST /api/documents/:id/complete` — the server verifies the object exists,
   marks the document `QUEUED` and enqueues a BullMQ job. The worker extracts
   text, chunks it (~1.2k chars w/ overlap), embeds batches, and flips the
   document to `READY` (or `FAILED` with a visible error).

### Chat SSE protocol

`POST /api/chat` responds with `text/event-stream`:

```
event: meta        data: {"conversationId":"…","title":"…"}
event: citations   data: {"citations":[{"index":1,"fileName":"guide.pdf","snippet":"…",…}]}
event: token       data: {"token":"Based "}
event: token       data: {"token":"on "}
…
event: done        data: {"messageId":"…"}
```

On failures mid-stream an `event: error` frame is sent; partial answers are
still persisted. `conversationId` may be omitted — a conversation is created
automatically from the first question.

## Environment variables

See [.env.example](./.env.example) for the annotated list. Required:
`DATABASE_URL`, `AUTH_SECRET` (≥16 chars), `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY` (MinIO defaults work with compose). `REDIS_URL` defaults
to `redis://localhost:6379`. Set `OPENAI_API_KEY` for real LLM responses.

## Scripts

| Command             | Purpose                                     |
| ------------------- | ------------------------------------------- |
| `npm run dev`       | Next.js dev server                          |
| `npm run build`     | `prisma generate` + production build        |
| `npm run start`     | Production server                           |
| `npm run worker`    | BullMQ ingestion worker                     |
| `npm run worker:dev`| Worker in watch mode                        |
| `npm run db:migrate`| Apply migrations (`prisma migrate deploy`)  |
| `npm run db:push`   | Dev-sync schema without migrations          |
| `npm run db:studio` | Prisma Studio                               |
| `npm run typecheck` | `tsc --noEmit`                              |

## Repo layout

```
prisma/                 schema + hand-written pgvector migration (HNSW index)
src/
  middleware.ts         edge gate for /dashboard (JWT check, no DB)
  app/
    page.tsx            landing
    login/ register/    auth pages (client forms)
    dashboard/          documents panel (presigned upload) + chat panel (SSE)
    api/                auth / workspaces / documents / conversations / chat
  lib/                  env, auth (jose+bcrypt), s3, queue, ai, rag, chunking…
  worker/               BullMQ worker: extract → chunk → embed → pgvector
```

## Production notes / roadmap

- The initial migration enables `vector` and builds an HNSW index; if you bump
  embedding dimensions, update both the `vector(1536)` column and
  `EMBEDDING_DIMENSIONS` in `src/lib/ai.ts`.
- Worker is idempotent and retries jobs (3 attempts, exponential backoff);
  reprocessing replaces a document's chunks.
- Scale the worker horizontally (same queue name, multiple processes); BullMQ
  dedupes per-document jobs via `jobId`.
- Not in the MVP (deliberate scope): workspace member invites UI, Stripe
  billing, rate limiting, OCR for scanned PDFs, upload progress bars (XHR),
  orphan-bucket reaper for deleted workspaces.
