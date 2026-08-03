import { z } from "zod";

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const registerSchema = z.object({
  email: z.string().email("A valid email is required").max(255),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().max(120).optional(),
  workspaceName: z.string().max(120).optional(),
});

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1, "Password is required").max(200),
});

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

export const createWorkspaceSchema = z.object({
  name: z.string().min(1, "Workspace name is required").max(120),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().min(1).max(120),
});

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
]);

export const presignDocumentSchema = z.object({
  fileName: z.string().min(1, "fileName is required").max(255),
  contentType: z
    .string()
    .min(1)
    .refine((value) => ALLOWED_MIME_TYPES.has(value), {
      message: `Unsupported file type. Allowed: ${[...ALLOWED_MIME_TYPES].join(", ")}`,
    }),
  sizeBytes: z.number().int().positive(),
});

// ---------------------------------------------------------------------------
// Conversations & chat
// ---------------------------------------------------------------------------

export const createConversationSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().max(200).optional(),
});

export const chatRequestSchema = z.object({
  workspaceId: z.string().min(1),
  conversationId: z.string().min(1).optional(),
  message: z.string().min(1, "message is required").max(8000),
});
