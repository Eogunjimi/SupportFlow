import { PrismaClient } from "@prisma/client";

/**
 * Lazily-instantiated Prisma singleton.
 *
 * Lazy access matters here: `next build` imports route modules to collect page
 * data, and we don't want the client to require DATABASE_URL merely because a
 * module was imported. The Proxy defers instantiation to first actual use,
 * while preserving the `PrismaClient` type at every call site.
 */

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.prisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrisma();
    const value = Reflect.get(client, prop);
    // Bind methods to the real client so private fields keep working.
    return typeof value === "function" ? value.bind(client) : value;
  },
}) as PrismaClient;
