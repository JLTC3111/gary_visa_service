# R2 storage for case documents and profile photos

New case documents and profile photos can be stored in the private R2 bucket `gary-visa-operational-profile`. This was **switched on for the live site on 25 December 2026**; a new project starts with it off. Profile details such as names and phone numbers remain in the database.

## How access works

- The bucket is private: no custom domain and no `r2.dev` address. Documents use the `documents/` prefix and photos use `avatars/`.
- For every request the database checks the signed-in person's access, with the same rules as the case or the photo. Documents open through a link that lasts one minute. Photos are returned by the server.
- Uploads are read back and checked before they appear in a case. Unfinished uploads are removed after about an hour, when the next document is uploaded.
- Permanent deletion of a case waits until R2 confirms that each file is gone.

## Activation order

1. In Cloudflare, confirm that public access is off for the bucket and that it has no lifecycle, lock or retention rule. Create an Object Read & Write token limited to this bucket, separate from the CMS token.
2. Apply `supabase/migrations/20261224110000_visa_private_r2_files.sql`. It follows `20261224093000_visa_cms_r2_media.sql`.
3. Set the Edge Function secrets `VISA_R2_ACCOUNT_ID`, `VISA_R2_PRIVATE_BUCKET` (`gary-visa-operational-profile`), `VISA_R2_PRIVATE_ACCESS_KEY_ID` and `VISA_R2_PRIVATE_SECRET_ACCESS_KEY`. Deploy `visa-private-files` and `visa-profile-avatar`.
4. Set `privateFilesOnR2: true` in `dist/config.js` and deploy the site. Ask staff to reload the portal.
5. Turn on photos first, check them, then turn on documents:

   ```sql
   insert into gary_private.private_r2_config(bucket, documents, photos)
   values ('gary-visa-operational-profile', false, true)
   on conflict (singleton) do update set documents = excluded.documents, photos = excluded.photos;

   update gary_private.private_r2_config set documents = true;
   ```

6. With test accounts, check that a customer can upload and open a document, another customer cannot open it, and permanent deletion of a test case removes its files from the bucket.

## Turning it off

```sql
update gary_private.private_r2_config set documents = false, photos = false;
```

New files return to Supabase. Keep the bucket, secrets, functions and `privateFilesOnR2` while any file is in R2.

## Existing files

Files already in Supabase stay there and keep working. Copying them to R2 is a separate step, to run after this has been checked with live test files. Do not delete the Supabase buckets.
