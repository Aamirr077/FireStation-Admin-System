# Incident camera and location upgrade

## Deployment

1. Run `migrations/001_incident_capture.sql` in the existing project's Supabase SQL editor before deploying the updated applications. It adds nullable photo/coordinate fields and a private `incident-photos` storage bucket; it does not remove existing records or change statuses.
2. Configure the API's existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE`. Keep the service role key on the server. Set the existing JWT and CORS environment variables as before.
3. Serve the reporter application over HTTPS (localhost is supported for development). Set `NEXT_PUBLIC_API_URL` to the API URL and allow the reporter/admin origins in the existing CORS configuration.
4. Optionally set `REVERSE_GEOCODING_URL` to a trusted reverse-geocoding endpoint that accepts `lat`, `lon`, and `format=jsonv2` query parameters and returns JSON containing `display_name`. Use a service/adapter with suitable authentication, usage limits, and privacy terms. No external provider is enabled by default. Missing/failed lookups preserve coordinates and manual address entry. Existing typed addresses are not overwritten.

## Behavior

- Public `POST /incidents` requires a description and accepts an optional address, optional JPEG data URL (`photo`) from the camera UI, and optional paired coordinates. Missing addresses are stored as empty strings, and missing photos/coordinates as null. Images are bounded to 2 MB and 1280 pixels on their longest edge in the capture UI. The backend checks payload size, MIME declaration, and JPEG boundary bytes; it does not verify incident content or prove image provenance.
- The backend stores photos at `<incident ID>/capture.jpg`. Incident insertion failures trigger image cleanup. Incident deletion also attempts image cleanup; a cleanup failure is logged for maintenance.
- Admin list/detail endpoints return one-hour signed image links from private storage. The incident list refreshes every 15 seconds while visible. Reopen details to obtain a fresh link if a long-open image link expires.
- Authenticated admin manual reporting uses `POST /incidents/manual` and remains usable without a camera. Existing development authentication bypass behavior is unchanged.
- Existing records without photos/coordinates remain readable. Dispatch and resolution endpoints and status values are unchanged.
- The browser takes a single location reading, never watches position, and permits manual-address submission when location is unavailable. The reporter's position is labeled separately from the reported address.

## Verification

Run from the repository root:

```sh
node --import tsx --test apps/api/tests/incident-capture.test.ts
pnpm exec tsc --noEmit -p apps/api/tsconfig.json
pnpm exec tsc --noEmit --incremental false -p apps/users/tsconfig.json
pnpm exec tsc --noEmit --incremental false -p apps/admin/tsconfig.json
```

Automated tests cover optional photo validation and description-only submissions, paired/ranged optional coordinates, address/description validation, authenticated manual creation, private image link retrieval, correct incident/photo associations, failed upload/save behavior, and reverse-geocoding fallback. Database/storage calls in route tests are mocks, not live Supabase verification.

Still perform the following against the configured database and supported phone/desktop browsers:

- Camera permission granted, denied, unavailable; capture, preview, retake, cancel, and submission without a photo or address.
- Location granted, denied, timeout; address lookup success/failure and manual address preservation.
- Submit a real report and confirm its database fields, storage image, ID, timestamp, admin thumbnail/detail/map link, and automatic list refresh.
- Check legacy incidents and admin manual creation, then dispatch/resolve with existing vehicles and confirm existing statuses and dashboard counts.
- Delete a test incident and confirm its photo is removed.

These device, live database, and full dispatch checks were not performed in this checkout, which has no Supabase environment configuration.
