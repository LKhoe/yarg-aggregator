import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
  UploadPartCommand,
} from "@aws-sdk/client-s3";

// Gameplay videos and photos live in this app's bucket on local-infra's Garage. The bucket is never
// public: /api/gameplay/media/[id]/file streams objects after an access check. Same adapter as
// my-recipes' lib/services/storage.ts, plus multipart uploads and ranged reads for video.

declare global {
  var s3Client: S3Client | undefined;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured (gameplay storage, see .env.example).`);
  return value;
}

function bucket(): string {
  return requireEnv("S3_BUCKET");
}

function client(): S3Client {
  globalThis.s3Client ??= new S3Client({
    endpoint: requireEnv("S3_ENDPOINT"),
    region: process.env.S3_REGION || "garage",
    credentials: {
      accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
    },
    // Garage serves buckets by path (http://localinfra-s3:3900/<bucket>/<key>), not by subdomain.
    forcePathStyle: true,
    // The SDK's default extra CRC checksums are an AWS addition other S3 servers may not all
    // accept; only send them when an operation requires one.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return globalThis.s3Client;
}

export function isStorageConfigured(): boolean {
  return Boolean(
    process.env.S3_ENDPOINT && process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY,
  );
}

export type StoredObject = {
  body: ReadableStream;
  contentLength?: number;
  contentType?: string;
  /** Set for a ranged read: `bytes start-end/total`. */
  contentRange?: string;
};

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await client().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
}

/** `null` when the object doesn't exist; `"unsatisfiable"` for a range past the end. */
export async function getObject(key: string, range?: string | null): Promise<StoredObject | null | "unsatisfiable"> {
  try {
    const res = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: key, Range: range ?? undefined }));
    if (!res.Body) return null;
    return {
      body: res.Body.transformToWebStream(),
      contentLength: res.ContentLength,
      contentType: res.ContentType,
      contentRange: res.ContentRange,
    };
  } catch (err) {
    if (err instanceof NoSuchKey) return null;
    if (err instanceof S3ServiceException && err.$metadata.httpStatusCode === 416) return "unsatisfiable";
    throw err;
  }
}

/** Deleting a key that doesn't exist is not an error (S3 semantics). */
export async function deleteObjects(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await client().send(
    new DeleteObjectsCommand({ Bucket: bucket(), Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }),
  );
}

export async function createMultipartUpload(key: string, contentType: string): Promise<string> {
  const res = await client().send(new CreateMultipartUploadCommand({ Bucket: bucket(), Key: key, ContentType: contentType }));
  if (!res.UploadId) throw new Error("S3 returned no UploadId");
  return res.UploadId;
}

export async function uploadPart(key: string, uploadId: string, partNumber: number, body: Buffer): Promise<string> {
  const res = await client().send(
    new UploadPartCommand({ Bucket: bucket(), Key: key, UploadId: uploadId, PartNumber: partNumber, Body: body }),
  );
  if (!res.ETag) throw new Error("S3 returned no ETag");
  return res.ETag;
}

export async function completeMultipartUpload(
  key: string,
  uploadId: string,
  parts: { n: number; etag: string }[],
): Promise<void> {
  await client().send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.n, ETag: p.etag })) },
    }),
  );
}

/** Frees the parts of an unfinished upload; an unknown upload id is not an error. */
export async function abortMultipartUpload(key: string, uploadId: string): Promise<void> {
  try {
    await client().send(new AbortMultipartUploadCommand({ Bucket: bucket(), Key: key, UploadId: uploadId }));
  } catch (err) {
    if (err instanceof S3ServiceException && err.$metadata.httpStatusCode === 404) return;
    throw err;
  }
}

/** Cheap reachability + credentials check. */
export async function checkBucket(): Promise<void> {
  await client().send(new HeadBucketCommand({ Bucket: bucket() }));
}
