import {config} from './config.js';

// Case documents and profile photos in the private R2 bucket. The browser never
// receives storage credentials; the server checks the caller's access each time.
async function request(db, method, kind, id, file) {
  const {data, error} = await db.functions.invoke('visa-private-files', {
    method, body: file, headers: {'x-file-id': id, 'x-file-kind': kind, ...(file ? {'Content-Type': file.type} : {})},
  });
  if (!error) return data;
  const code = (await error.context?.json?.().catch(() => null))?.error;
  throw new Error(code === 'documentType' ? code : 'documentUnavailable');
}

// Resolves false when new documents should use Supabase Storage.
export async function storeCaseDocument(db, caseId, file, enabled = config.privateFilesOnR2) {
  if (!enabled) return false;
  const reserved = await db.rpc('gary_reserve_document', {
    p_application_id: caseId, p_name: file.name.slice(0, 200), p_mime: file.type, p_size: file.size,
  });
  if (reserved.error) throw reserved.error;
  if (!reserved.data) return false;
  const {id} = reserved.data;
  try {
    if ((await request(db, 'PUT', 'document', id, file))?.ok === true) return true;
    throw new Error('documentUnavailable');
  } catch (error) {
    // The file may have been stored before its response was lost.
    try { if ((await request(db, 'POST', 'document', id))?.ok === true) return true; } catch { /* Report the upload error. */ }
    await request(db, 'DELETE', 'document', id).catch(() => {});
    throw error;
  }
}

export async function caseDocumentUrl(db, id) {
  const url = new URL((await request(db, 'GET', 'document', id)).url);
  if (url.protocol !== 'https:' || !/^[a-f0-9]{32}(?:\.(?:eu|us|fedramp))?\.r2\.cloudflarestorage\.com$/.test(url.hostname)) throw new Error('documentUnavailable');
  return url;
}

export const removeCaseFile = (db, id) => request(db, 'DELETE', 'document', id);

export async function profilePhotoBlob(db, userId) {
  return new Blob([await request(db, 'GET', 'photo', userId)], {type: 'image/webp'});
}

// Photos are at most 100 KB. Data URLs need no wider image policy or cleanup.
export async function profilePhotoUrl(db, userId) {
  const bytes = new Uint8Array(await (await profilePhotoBlob(db, userId)).arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return 'data:image/webp;base64,' + btoa(binary);
}
