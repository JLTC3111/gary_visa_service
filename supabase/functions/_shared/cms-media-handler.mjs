import {storageRef, StorageOperationError} from './storage/index.mjs';
import {FileError, removeVerified, storeVerified} from './verified-file.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const maxBytes = 5 * 1024 * 1024;
const databaseCodes = new Set(['CMS_MEDIA_DENIED', 'CMS_MEDIA_PENDING']);

// PUT stores a reserved image, POST rechecks one whose response was lost, and
// DELETE completes a removal the database has already prepared.
export function createCmsMediaHandler({url, publishableKey, serviceKey, bucket, publicOrigin, storage, fetcher = fetch, timeout = 12_000}) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-cms-media-id',
    'Access-Control-Allow-Methods': 'PUT, POST, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
  };
  const json = (body, status = 200) => Response.json(body, {status, headers: cors});
  const system = {apikey: serviceKey};
  if (!serviceKey.startsWith('sb_secret_')) system.Authorization = `Bearer ${serviceKey}`;

  async function rpc(name, body, headers) {
    const response = await fetcher(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: {...headers, 'Content-Type': 'application/json'},
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
    });
    const result = await response.json().catch(() => null);
    if (response.ok) return result;
    if (response.status === 401) throw new FileError('CMS_MEDIA_DENIED', 401);
    if (databaseCodes.has(result?.message)) throw new FileError(result.message, result.code === '42501' ? 403 : 409);
    throw new FileError('CMS_MEDIA_MISSING', 502);
  }
  const settle = (id, result, digest = null) =>
    rpc('gary_cms_r2_settle', {p_id: id, p_result: result, p_sha256: digest}, system);

  const codes = {invalid: 'CMS_MEDIA_INVALID', missing: 'CMS_MEDIA_MISSING', unavailable: 'CMS_MEDIA_NOT_PUBLIC'};
  const store = (request, ref, target) => storeVerified({storage, ref, target, request, codes, cacheSeconds: 300,
    settle: digest => settle(target.id, 'ready', digest)});
  async function remove(ref, target) {
    if (await removeVerified(storage, ref) && await settle(target.id, 'removed') === 'removed') return;
    throw new FileError('CMS_MEDIA_PENDING', 409);
  }

  return async request => {
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
    const removing = request.method === 'DELETE';
    if (!removing && !['PUT', 'POST'].includes(request.method)) return json({error: 'CMS_MEDIA_INVALID'}, 405);
    const fallback = removing ? 'CMS_MEDIA_PENDING' : 'CMS_MEDIA_MISSING';
    try {
      const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
      const id = request.headers.get('x-cms-media-id') ?? '';
      if (!token) throw new FileError('CMS_MEDIA_DENIED', 401);
      if (!uuid.test(id)) throw new FileError('CMS_MEDIA_INVALID', 400);
      const target = await rpc('gary_cms_r2_target', {p_id: id, p_action: removing ? 'remove' : 'store'},
        {apikey: publishableKey, Authorization: `Bearer ${token}`});
      if (target?.bucket !== bucket || target.public_origin !== publicOrigin ||
          !Number.isSafeInteger(target.size_bytes) || target.size_bytes < 1 || target.size_bytes > maxBytes) {
        throw new FileError(fallback, 503);
      }
      if (target.state === (removing ? 'removed' : 'ready')) return json({ok: true});
      if (!removing && target.state !== 'reserved') throw new FileError('CMS_MEDIA_NOT_PUBLIC', 409);
      const ref = storageRef('r2', bucket, target.object_path);
      await (removing ? remove(ref, target) : store(request, ref, target));
      return json({ok: true});
    } catch (error) {
      if (error instanceof FileError) return json({error: error.message}, error.status);
      if (error instanceof StorageOperationError) {
        console.warn('[Gary Visa R2] Storage operation failed', {code: error.code, status: error.status});
      }
      return json({error: fallback}, 502);
    }
  };
}
