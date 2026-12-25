import {createPrivateFilesHandler} from '../_shared/private-files-handler.mjs';
import {r2Storage, required, supabaseSettings} from '../_shared/runtime.ts';

const bucket = required('VISA_R2_PRIVATE_BUCKET');

Deno.serve(createPrivateFilesHandler({...supabaseSettings(), bucket, storage: r2Storage(bucket, 'VISA_R2_PRIVATE')}));
