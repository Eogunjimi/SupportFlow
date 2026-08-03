import type { RedisOptions } from "ioredis";

/**
 * Builds ioredis connection options from REDIS_URL.
 *
 * BullMQ requires `maxRetriesPerRequest: null` on blocking connections used by
 * Workers; using the same options for producers keeps behavior consistent.
 */
export function redisConnectionOptions(): RedisOptions {
  const raw = process.env.REDIS_URL ?? "redis://localhost:6379";
  const url = new URL(raw);
  const db = url.pathname && url.pathname !== "/" ? Number(url.pathname.slice(1)) : 0;

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number.isFinite(db) ? db : 0,
    tls: url.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}
