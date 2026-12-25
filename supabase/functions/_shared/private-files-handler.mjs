import {storageRef, StorageOperationError} from './storage/index.mjs';
import {FileError, readExactly, removeVerified, storeVerified} from './verified-file.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const codes = {invalid: 'documentType', missing: 'documentUnavailable', unavailable: 'documentUnavailable'};
const maxPhotoBytes = 100 * 1024;

// The bucket is private and holds two separate prefixes.
export const documentRef = (bucket, path) => storageRef('r2', bucket, `documents/${path}`);
export const photoRef = (bucket, path) => storageRef('r2', bucket, `avatars/${path}`);

// Documents: PUT stores a reservation, POST rechecks one whose response was
// lost, DELETE removes a discarded or purged file, GET returns a one-minute
// link. Photos: GET returns the bytes. Every request is authorized by the
// database with the caller's own session before R2 is contacted.
export function createPrivateFilesHandler({url, publishableKey, serviceKey, bucket, storage, fetcher = fetch, timeout = 12_000,
  defer = task => globalThis.EdgeRuntime?.waitUntil(task)}) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-file-id, x-file-kind',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
  };
  const json = (body, status = 200) => Response.json(body, {status, headers: cors});
  const system = {apikey: serviceKey};
  if (!serviceKey.startsWith('sb_secret_')) system.Authorization = `Bearer ${serviceKey}`;

  async function rpc(name, body, headers = system) {
    const response = await fetcher(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: {...headers, 'Content-Type': 'application/json'},
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
    });
    const result = await response.json().catch(() => null);
    if (response.ok) return result;
    if (response.status === 401 || result?.code === '42501') throw new FileError('documentUnavailable', response.status === 401 ? 401 : 403);
    throw new FileError('documentUnavailable', 502);
  }
  const settle = (id, result, digest = null) => rpc('gary_document_settle', {p_id: id, p_result: result, p_sha256: digest});

  async function remove(target) {
    if (target.bucket !== bucket) throw new FileError('documentUnavailable', 503);
    if (await removeVerified(storage, documentRef(bucket, target.object_path)) && await settle(target.id, 'removed') === 'removed') return;
    throw new FileError('documentUnavailable', 409);
  }

  async function sweep() {
    for (const target of await rpc('gary_document_cleanup', {})) await remove(target).catch(() => {});
  }

  async function photo(id, caller) {
    const location = await rpc('visa_avatar_location', {p_user_id: id}, caller);
    if (!location?.path) throw new FileError('documentUnavailable', 404);
    const ref = photoRef(bucket, location.path);
    const {sizeBytes, contentType} = await storage.stat(ref);
    if (contentType !== 'image/webp' || sizeBytes > maxPhotoBytes) throw new FileError('documentUnavailable', 409);
    const bytes = await readExactly(await storage.download(ref, {signal: AbortSignal.timeout(timeout)}), sizeBytes);
    if (!bytes) throw new FileError('documentUnavailable', 502);
    return new Response(bytes, {headers: {...cors, 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff'}});
  }

  return async request => {
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
    try {
      const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
      const id = request.headers.get('x-file-id') ?? '', kind = request.headers.get('x-file-kind');
      if (!token) throw new FileError('documentUnavailable', 401);
      if (!uuid.test(id) || !['document', 'photo'].includes(kind) || !['GET', 'PUT', 'POST', 'DELETE'].includes(request.method) ||
          (kind === 'photo' && request.method !== 'GET')) throw new FileError('documentUnavailable', 400);
      const caller = {apikey: publishableKey, Authorization: `Bearer ${token}`};
      if (kind === 'photo') return await photo(id, caller);
      if (request.method === 'GET') {
        const location = await rpc('gary_document_location', {p_id: id}, caller);
        if (!location?.object_path) throw new FileError('documentUnavailable', 404);
        return json({url: await storage.signDownload(documentRef(bucket, location.object_path), {expiresInSeconds: 60})});
      }
      const removing = request.method === 'DELETE';
      const target = await rpc('gary_document_target', {p_id: id, p_action: removing ? 'remove' : 'store'}, caller);
      if (removing) { await remove(target); return json({ok: true}); }
      if (target?.bucket !== bucket) throw new FileError('documentUnavailable', 503);
      if (target.state === 'ready') return json({ok: true});
      if (target.state !== 'reserved') throw new FileError('documentUnavailable', 409);
      await storeVerified({storage, ref: documentRef(bucket, target.object_path), target, request, codes,
        settle: digest => settle(target.id, 'ready', digest)});
      defer(sweep().catch(() => {}));
      return json({ok: true});
    } catch (error) {
      if (error instanceof FileError) return json({error: error.message}, error.status);
      if (error instanceof StorageOperationError) console.warn('[Gary Visa R2] Private file operation failed', {code: error.code, status: error.status});
      return json({error: 'documentUnavailable'}, 502);
    }
  };
}
