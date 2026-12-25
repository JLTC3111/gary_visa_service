// Publishable client configuration. These values are intentionally public.
// Authorization is enforced by Supabase Auth, database RLS and private storage policies.
export const config = Object.freeze({
  supabaseUrl: 'https://duyiihsmaqfgwezmsnjs.supabase.co',
  supabasePublishableKey: 'sb_publishable_gvmM9ng8dqbW0MESrN7zlA_8VrahsP8',
  // HTTPS origin of the R2 bucket for CMS images, also listed in each page's
  // img-src policy. The database decides whether new images use R2.
  cmsMediaOrigin: 'https://visa-media.garyagency.com',
  // Set true only after the private R2 migration and functions are live. The
  // database then decides whether each new file uses R2.
  privateFilesOnR2: false,
  documentBucket: 'gary-documents',
  maxDocumentBytes: 10 * 1024 * 1024
});
