# R2 storage for CMS images

New CMS images can be stored in Cloudflare R2. This was **switched on for the live site on 25 December 2026**; a new project starts with it off. Existing images stay on Supabase. Customer documents and profile photos use [a separate private bucket](r2-private-files-activation.md).

## How it works

1. `gary_cms_reserve_media` records the provider for each new image. It chooses R2 only when `gary_private.cms_r2_config` is enabled.
2. The browser sends an R2 image to the `visa-cms-media` Edge Function. The database authorizes the staff member, then the function uploads the file, reads it back, checks type, size and SHA-256, and marks it ready.
3. Removal is prepared in the database (unused images only, Site Owner only), performed by the function, and settled after R2 confirms that the object is gone.

## Choosing the image address

The image address is `https://visa-media.garyagency.com`. Each image and published article records its full address, so do not enable uploads with an `r2.dev` address: Cloudflare limits it to development use.

R2 custom domains need the domain to be in the same Cloudflare account as the bucket. On 24 December 2026, `garyagency.com` used PA Vietnam's nameservers.

1. Add `garyagency.com` to the Cloudflare account that owns the bucket.
2. Compare Cloudflare's imported records with a full export from PA Vietnam. Copy anything missing, including email (MX, SPF, DKIM, DMARC), `visa.garyagency.com` and the wildcard record. Turn off DNSSEC at the registrar first if it is on.
3. Keep existing website records as **DNS only** for the move, then change the nameservers at the registrar and wait for the domain to show **Active**.
4. Check every website and email. Then open the bucket, choose **Settings > Custom Domains > Add**, enter `visa-media.garyagency.com`, and wait for **Active**. The wildcard record can answer for this name earlier, so a DNS response alone does not mean R2 is connected.
5. Turn off the bucket's `r2.dev` address.

## Activation order

Use a staging project first, with its own bucket and credentials. The Supabase image address is fixed to the current project in the SQL and client, as it was before this change; a separate staging project needs that adjusted.

1. The CMS bucket is `gary-visa-cms-media`. Connect an HTTPS custom domain to it. Create an Object Read & Write token limited to that bucket. The browser never contacts the S3 endpoint, so the bucket needs no CORS rule.
2. Apply `supabase/migrations/20261224093000_visa_cms_r2_media.sql`.
3. Set these Edge Function secrets, then deploy `visa-cms-media`:
   `VISA_R2_ACCOUNT_ID`, `VISA_R2_CMS_ACCESS_KEY_ID`, `VISA_R2_CMS_SECRET_ACCESS_KEY`, `VISA_R2_CMS_BUCKET` (`gary-visa-cms-media`), `VISA_R2_CMS_PUBLIC_ORIGIN` (`https://visa-media.garyagency.com`, without a trailing slash).
4. Deploy the site. `cmsMediaOrigin` in `dist/config.js` and `img-src` on all three pages already use this address, and `npm run check` fails if they differ.
5. Enable new R2 uploads:

   ```sql
   insert into gary_private.cms_r2_config(bucket, public_origin, enabled)
   values ('gary-visa-cms-media', 'https://visa-media.garyagency.com', true)
   on conflict (singleton) do update
     set bucket = excluded.bucket, public_origin = excluded.public_origin, enabled = excluded.enabled;
   ```

6. Ask staff to reload the portal. Upload an image, publish it as a cover, then upload and remove an unused image.

## Turning it off

```sql
update gary_private.cms_r2_config set enabled = false;
```

New images return to Supabase. Keep the bucket, secrets, Edge Function, `cmsMediaOrigin` and `img-src` entries while any R2 image exists.

Changing the bucket or domain later needs a data migration, because each image records its own location and the function serves one configured bucket. A removed image can remain in caches for up to five minutes, or longer if the domain has its own cache rules.

## Checks

```sh
node --test scripts/cms-r2.test.mjs
deno check --no-lock --node-modules-dir=none supabase/functions/visa-cms-media/index.ts
```
