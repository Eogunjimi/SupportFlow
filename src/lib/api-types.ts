/**
 * DTOs shared between API route handlers and client components.
 * Client-safe: no server-only imports allowed in this file.
 */

export type DocumentStatusDto =
  | "UPLOADING"
  | "QUEUED"
  | "PROCESSING"
  | "READY"
  | "FAILED";

export interface DocumentDto {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatusDto;
  error: string | null;
  chunkCount: number;
  createdAt: string;
}

export interface ConversationDto {
  id: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export type MessageRoleDto = "USER" | "ASSISTANT" | "SYSTEM";

export interface MessageDto {
  id: string;
  role: MessageRoleDto;
  content: string;
  citations: Citation[] | null;
  createdAt: string;
}

export interface Citation {
  index: number;
  chunkId: string;
  documentId: string;
  fileName: string;
  similarity: number;
  snippet: string;
}

export interface WorkspaceDto {
  id: string;
  name: string;
  slug: string;
  role: "OWNER" | "ADMIN" | "MEMBER";
}

export interface UserDto {
  id: string;
  email: string;
  name: string | null;
}

// --- SSE event payloads (POST /api/chat) -----------------------------------

export interface ChatMetaEvent {
  conversationId: string;
  title: string;
}

export interface ChatTokenEvent {
  token: string;
}

export interface ChatCitationsEvent {
  citations: Citation[];
}

export interface ChatDoneEvent {
  messageId: string | null;
}

export interface ChatErrorEvent {
  message: string;
}
