// Store and remove private or public files in R2 with the stored bytes, not a
// provider response, as the evidence. Callers authorize the target first.
export class FileError extends Error {
  constructor(code, status) { super(code); this.status = status; }
}

// Identify a file from its bytes, independently of the declared MIME type.
export function fileMime(bytes) {
  const tag = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (tag(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (tag(0, 4) === 'RIFF' && tag(8, 12) === 'WEBP') return 'image/webp';
  if (tag(4, 8) === 'ftyp' && ['avif', 'avis'].includes(tag(8, 12))) return 'image/avif';
  // PDF readers accept a short preamble before the header.
  if (tag(0, 1024).includes('%PDF-')) return 'application/pdf';
  return null;
}

// Return exactly `size` bytes, or null for any other length.
export async function readExactly(stream, size) {
  if (!stream) return null;
  const reader = stream.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) return offset === size ? bytes : null;
    if (offset + value.length > size) { await reader.cancel(); return null; }
    bytes.set(value, offset);
    offset += value.length;
  }
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

// PUT writes the request body. Any other method rechecks an earlier write.
// `settle` returns the authoritative state after the bytes are verified.
export async function storeVerified({storage, ref, target, request, settle, codes, cacheSeconds = 0, timeout = 30_000}) {
  let sent;
  if (request.method === 'PUT') {
    const bytes = await readExactly(request.body, target.size_bytes);
    if (!bytes || request.headers.get('content-type') !== target.mime_type || fileMime(bytes) !== target.mime_type) {
      throw new FileError(codes.invalid, 415);
    }
    sent = await sha256(bytes);
    try {
      await storage.upload(ref, bytes, {contentType: target.mime_type, cacheSeconds});
    } catch (error) {
      // The write may have succeeded, now or on an earlier attempt. The
      // stored bytes decide.
      if (!['conflict', 'provider_error', 'invalid_response', 'cancelled'].includes(error?.code)) throw error;
    }
  }
  const info = await storage.stat(ref);
  if (info.sizeBytes !== target.size_bytes || info.contentType !== target.mime_type) throw new FileError(codes.missing, 409);
  const stored = await readExactly(await storage.download(ref, {signal: AbortSignal.timeout(timeout)}), target.size_bytes);
  if (!stored || fileMime(stored) !== target.mime_type) throw new FileError(codes.invalid, 409);
  const digest = await sha256(stored);
  if (sent && digest !== sent) throw new FileError(codes.missing, 409);
  const state = await settle(digest);
  if (state === 'ready') return;
  // Removal started during this upload, so its object must not survive.
  if (state === 'deleting' || state === 'removed') await storage.remove(ref);
  throw new FileError(codes.unavailable, 409);
}

// True only after R2 reports that the object no longer exists.
export async function removeVerified(storage, ref) {
  await storage.remove(ref);
  try {
    await storage.stat(ref);
  } catch (error) {
    if (error?.code === 'not_found') return true;
    throw error;
  }
  return false;
}
