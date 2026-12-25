import {photoRef} from './private-files-handler.mjs';
import {removeVerified} from './verified-file.mjs';

// R2 transport for the shared profile-photo handler, which owns validation,
// authorization and cleanup scheduling.
export function r2Photos(bucket, storage) {
  return {
    async store(path, bytes) {
      const ref = photoRef(bucket, path);
      await storage.upload(ref, bytes, {contentType: 'image/webp', cacheSeconds: 0});
      const stored = await storage.stat(ref);
      if (stored.sizeBytes !== bytes.byteLength || stored.contentType !== 'image/webp') throw new Error('Avatar upload could not be verified');
    },
    remove: path => removeVerified(storage, photoRef(bucket, path)),
  };
}
