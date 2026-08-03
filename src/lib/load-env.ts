/**
 * Loads .env into process.env when running OUTSIDE Next.js (e.g. the BullMQ
 * worker via tsx). Next.js loads .env files on its own, so this is a no-op-safe
 * side import: `import "@/lib/load-env"` / `import "./lib/load-env"` first.
 */
try {
  // Node >= 20.12 / 22: built-in .env loader, no dependency needed.
  const loader = (process as { loadEnvFile?: (path?: string) => void }).loadEnvFile;
  if (typeof loader === "function") loader.call(process);
} catch {
  // .env missing or unreadable — fall back to real environment variables.
}
