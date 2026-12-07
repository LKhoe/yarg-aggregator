import { ApiError } from "./pipeline";

/**
 * Reads a binary request body (an upload part, a photo) into memory, refusing more than `max`
 * bytes without reading the rest: the declared Content-Length is checked first, then the stream
 * is counted (the header can be missing or wrong).
 */
export async function readRawBody(request: Request, max: number): Promise<Buffer> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw new ApiError(413, "Body is too large");
  if (!request.body) throw new ApiError(400, "Empty body");

  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new ApiError(413, "Body is too large");
    }
    chunks.push(value);
  }
  if (total === 0) throw new ApiError(400, "Empty body");
  return Buffer.concat(chunks, total);
}
