import {createCmsMediaHandler} from '../_shared/cms-media-handler.mjs';
import {r2Storage, required, supabaseSettings} from '../_shared/runtime.ts';

const bucket = required('VISA_R2_CMS_BUCKET');
const publicOrigin = required('VISA_R2_CMS_PUBLIC_ORIGIN');

Deno.serve(createCmsMediaHandler({
  ...supabaseSettings(), bucket, publicOrigin, storage: r2Storage(bucket, 'VISA_R2_CMS', publicOrigin),
}));
