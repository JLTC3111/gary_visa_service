import {AwsClient} from 'npm:aws4fetch@1.0.20';
import {createStorage} from './storage/index.mjs';
import {createR2Adapter} from './storage/r2.mjs';

export function required(name: string, value = Deno.env.get(name)) {
  if (!value) throw new Error(`Missing function setting ${name}`);
  return value;
}

export function supabaseSettings() {
  const apiKey = (dictionary: string, legacy: string) => {
    const keys = JSON.parse(Deno.env.get(dictionary) ?? '{}');
    return required(legacy, keys.default || Deno.env.get(legacy));
  };
  return {
    url: required('SUPABASE_URL'),
    publishableKey: apiKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
    serviceKey: apiKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
  };
}

// Send signed bytes with a known length; R2 rejects chunked uploads.
async function send(input: RequestInfo | URL): Promise<Response> {
  const request = input as Request;
  const body = request.body ? new Uint8Array(await request.arrayBuffer()) : undefined;
  return fetch(request.url, {
    method: request.method, headers: request.headers, body, redirect: 'error', signal: AbortSignal.timeout(45_000),
  });
}

// Each bucket has its own bucket-scoped key. A bucket without a public origin
// is private and can only be read through signed requests.
export function r2Storage(bucket: string, keyPrefix: string, publicOrigin?: string) {
  const signer = new AwsClient({
    accessKeyId: required(`${keyPrefix}_ACCESS_KEY_ID`), secretAccessKey: required(`${keyPrefix}_SECRET_ACCESS_KEY`),
    service: 's3', region: 'auto', retries: 0,
  });
  return createStorage({
    adapters: {r2: createR2Adapter({
      accountId: required('VISA_R2_ACCOUNT_ID'), signer, fetcher: send,
      publicOrigins: publicOrigin ? {[bucket]: publicOrigin} : {},
    })},
    buckets: [{provider: 'r2', bucket, publicRead: Boolean(publicOrigin)}],
  });
}
