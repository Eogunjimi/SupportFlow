import type {
  Conversation,
  Document,
  Message,
  Workspace,
  WorkspaceMember,
} from "@prisma/client";

import type {
  Citation,
  ConversationDto,
  DocumentDto,
  DocumentStatusDto,
  MessageDto,
  WorkspaceDto,
} from "./api-types";

export function toDocumentDto(
  doc: Document & { _count?: { chunks: number } },
): DocumentDto {
  return {
    id: doc.id,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    status: doc.status as DocumentStatusDto,
    error: doc.error,
    chunkCount: doc._count?.chunks ?? 0,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function toConversationDto(
  conversation: Conversation & { _count?: { messages: number } },
): ConversationDto {
  return {
    id: conversation.id,
    title: conversation.title,
    messageCount: conversation._count?.messages ?? 0,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  };
}

export function toMessageDto(message: Message): MessageDto {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    citations: (message.citations as Citation[] | null) ?? null,
    createdAt: message.createdAt.toISOString(),
  };
}

export function toWorkspaceDto(
  member: WorkspaceMember & { workspace: Workspace },
): WorkspaceDto {
  return {
    id: member.workspace.id,
    name: member.workspace.name,
    slug: member.workspace.slug,
    role: member.role,
  };
}
