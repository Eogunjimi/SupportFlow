import Link from "next/link";

const features = [
  {
    title: "Presigned uploads",
    body: "Files go straight from the browser to S3/R2, then a BullMQ worker extracts, chunks and embeds them into pgvector.",
  },
  {
    title: "Grounded answers",
    body: "Every reply is retrieved from your workspace documents and ships with inline source citations — no hallucinated FAQs.",
  },
  {
    title: "Real-time streaming",
    body: "Answers stream token-by-token over Server-Sent Events, with conversation history persisted per user.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500 font-bold text-white">
            S
          </div>
          <span className="text-lg font-semibold tracking-tight">SupportFlow AI</span>
        </div>
        <nav className="flex items-center gap-3">
          <Link
            href="/login"
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-300 transition hover:text-white"
          >
            Log in
          </Link>
          <Link
            href="/register"
            className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-400"
          >
            Get started
          </Link>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <span className="mb-6 rounded-full border border-indigo-400/30 bg-indigo-400/10 px-4 py-1 text-xs font-medium uppercase tracking-widest text-indigo-300">
          RAG support copilot
        </span>
        <h1 className="max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl">
          Answers from <span className="text-indigo-400">your documents</span>, not
          from thin air.
        </h1>
        <p className="mt-6 max-w-2xl text-base text-slate-400 sm:text-lg">
          SupportFlow AI ingests your PDFs, markdown and text files into a vector
          knowledge base and answers support questions with citations — streamed
          live, scoped per workspace.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/register"
            className="rounded-xl bg-indigo-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400"
          >
            Create your workspace
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl border border-slate-700 px-6 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
          >
            Open the dashboard
          </Link>
        </div>

        <div className="mt-20 grid w-full gap-5 text-left sm:grid-cols-3">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6"
            >
              <h3 className="text-sm font-semibold text-indigo-300">{feature.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{feature.body}</p>
            </div>
          ))}
        </div>
      </main>

      <footer className="px-6 py-6 text-center text-xs text-slate-600">
        Next.js · Prisma · pgvector · BullMQ · S3/R2 · SSE
      </footer>
    </div>
  );
}
