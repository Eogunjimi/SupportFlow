import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { getEnv } from "./env";

/**
 * S3-compatible object storage (AWS S3, Cloudflare R2, MinIO...) with
 * presigned URLs so browsers upload files directly to storage.
 */

let client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (!client) {
    const env = getEnv();
    client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  return client;
}

export function getBucket(): string {
  return getEnv().S3_BUCKET;
}

export interface PresignedUpload {
  url: string;
  method: "PUT";
  /** Headers the browser MUST send for the signature to match. */
  headers: Record<string, string>;
  expiresIn: number;
}

export async function createPresignedUploadUrl(params: {
  key: string;
  contentType: string;
  expiresIn?: number;
}): Promise<PresignedUpload> {
  const expiresIn = params.expiresIn ?? 300; // 5 minutes
  const command = new PutObjectCommand({
    Bucket: getBucket(),
    Key: params.key,
    ContentType: params.contentType,
  });
  const url = await getSignedUrl(getS3Client(), command, { expiresIn });
  return {
    url,
    method: "PUT",
    headers: { "Content-Type": params.contentType },
    expiresIn,
  };
}

export async function objectExists(key: string): Promise<boolean> {
  try {
    await getS3Client().send(new HeadObjectCommand({ Bucket: getBucket(), Key: key }));
    return true;
  } catch {
    return false;
  }
}

/** Downloads an object into memory (used by the worker; files are small for the MVP). */
export async function getObjectBuffer(key: string): Promise<Buffer> {
  const response = await getS3Client().send(
    new GetObjectCommand({ Bucket: getBucket(), Key: key }),
  );
  if (!response.Body) throw new Error(`Object "${key}" has no body`);
  const bytes = await response.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function deleteObject(key: string): Promise<void> {
  await getS3Client().send(new DeleteObjectCommand({ Bucket: getBucket(), Key: key }));
}
