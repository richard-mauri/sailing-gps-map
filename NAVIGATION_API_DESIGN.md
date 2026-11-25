# Online Navigation Library — Saved Views API design

Issue #40. Proposed contract, not deployed. Builds on the verified Cloudflare KV proof of concept in [WORKER_EXPORT_POC.md](WORKER_EXPORT_POC.md). Existing sailing-map-library Worker, NAVIGATION_DATA binding and sailing-navigation-data namespace remain the intended infrastructure. No R2, additional Worker or GitHub navigation-data repository.

## API and record ownership

Keep public /catalog.json and /maps/{id} behavior unchanged. Dispatch navigation paths before the public map method gate. All navigation operations except preflight require authentication. The proposed v1 interface uses the following routes:

| Method | Path | Result |
| --- | --- | --- |
| POST | /navigation/v1/views | 201, created record ID and summary |
| GET | /navigation/v1/views | 200, owned record summaries and optional opaque next cursor |
| GET | /navigation/v1/views/{id} | 200, existing Saved Views JSON transfer document containing one view |
| DELETE | /navigation/v1/views/{id} | 204, deletion accepted |

POST accepts the current sailing-gps-map-saved-views version 1 JSON document containing exactly one validated saved view; 64 KiB UTF-8 maximum, trimmed nonempty name at most 40 characters, finite geographic coordinates and zoom 0–22. Reuse existing serialization and validation; do not send live GPS or active/stopped unsaved tracks. Record envelope may contain id, createdAt and the transfer document. Generate UUID server-side; immutable records, no overwrite or rename endpoint in this phase. Repeated exports intentionally create distinct records; no automatic retries of writes and no implicit deduplication. The UI reports uncertain outcomes and offers refresh rather than promising cancellation of a committed write.

Keys: navigation/v1/users/{serverDerivedUserId}/views/{uuid}. Validate canonical UUID path IDs, never accept an arbitrary KV key or a client-provided owner prefix. Derive owner from a successfully verified credential, not a browser header or record name. Use a server-controlled opaque stable user ID. Put bounded summary metadata (name, createdAt, id) on the KV record for list operations; do not expose coordinates in list summaries. List only the authenticated prefix, bounded page size (e.g. 50), pass validated bounded cursors to KV and never change the prefix on pagination. Return no other user's records, including for guessed IDs. GET and DELETE construct the key from the authenticated principal. Missing GET returns 404; DELETE is idempotent and returns 204 for an already absent own key, without disclosing other owners. No bulk delete. No endpoint for test/views/ legacy proof-of-concept keys; no migration or automatic deletion.

## Authentication and browser integration

Proposed lightweight credential model for this small deployment: individual high-entropy bearer credentials issued by the owner out of band; server-side credential registry maps token digests to stable user IDs. A Worker secret can hold a small bounded registry initially; never store raw credentials in public source, KV navigation records, URLs or logs. Compare digests using constant-time comparison where supported. Reject missing, invalid, revoked or malformed credentials with 401. Revocation/rotation must preserve stable user identity. Ordinary users are distinct from the administrator; no shared admin credential or implicit cross-user access. This is a proposed model requiring owner approval and implementation review; do not silently reuse the proof-of-concept token. Consider existing suite authentication only if it can be verified without exposing unrelated services or credentials. Disable or isolate the legacy test route before real records are enabled.

Browser prompts for individual credential when needed; keep it in memory for the current session only, no localStorage, service-worker cache, or automatic transmission at startup. Explicit sign-out clears it. Fetch uses HTTPS, credentials omit, redirect error, no-store; never send token to an unapproved origin. CORS allowlist exact production origin https://gps.themauris.org and explicitly approved test origins only. OPTIONS on recognized navigation paths returns 204 for allowed Origin/method/headers (Authorization, Content-Type); reject unknown origins. Return matching Access-Control-Allow-Origin and Vary: Origin on allowed-origin successes and errors. Permit POST, GET, DELETE as applicable to path; no wildcard for private endpoints. Requests without Origin (authorized dashboard/CLI) still require credentials. Origin is not authorization.

## UI and deletion semantics

Saved Views local selector and controls remain independent of online selector. Add Export Online for selected local view; confirmation identifies selected record and destination. Load Online Views explicitly fetches owned list; Import Online retrieves selected record and uses existing local merge validation/capacity/duplicate rules. Delete Online identifies selected remote record by name and ID, requires explicit confirmation, then sends DELETE for that ID. Disable repeat actions while pending; cancellation before sending leaves remote data unchanged. After successful deletion remove the selected item from current online presentation, then refresh on explicit request. Never delete local counterpart or alter map position/GPS, regardless of remote operation. Local Delete never touches online storage. An error leaves local data untouched; do not optimistically claim success before server acknowledgment.

## KV consistency and errors

KV is eventually consistent; creation or deletion may not immediately appear in lists or reads at other locations. A 201 or 204 acknowledges a completed KV operation, not global visibility. UI should explain possible delay, suppress a just-deleted ID in the current session as needed, and allow explicit refresh. No check-then-put uniqueness guarantee or transactional quota claims. Immutable server-generated IDs avoid overwrite races. Bound request size, list page size and UI response parsing; evaluate practical per-user quotas and account-level free limits before production. Handle 400 malformed payload/ID, 401 auth, 403 disallowed origin, 404 missing record, 405 method, 413 size, 415 media type, 429 quota/rate limit if enforceable, 502 storage error, 503 missing configuration. Responses must be no-store and must not leak keys, tokens, stack traces or another owner's information. No background sync, telemetry, automatic eviction, or deletion of unrelated data. Preview must have isolated KV before real data; rotate test token before further authenticated use.

## Implementation order and acceptance

1. Implement and test Worker authorization, CORS and POST first with synthetic records; preserve map routes. Owner separately authorizes dashboard changes/deployment.
2. Implement selected Saved View Export Online in a scoped browser PR; verify Mac and iPhone Safari HTTPS preview, no automatic startup requests, cancel/offline/error cases, and KV contents.
3. Implement authenticated list and retrieval and explicit online deletion, then browser list/import/delete controls. Verify cross-user access rejection for list, get and delete, invalid IDs and cursors, repeated delete, storage failure, eventual consistency and explicit confirmation. Confirm local counterpart survives online deletion and remote counterpart survives local deletion.
4. Regress NOAA/USGS catalog, HEAD and full download/install/offline operation, all existing local JSON/GPX transfer and GPS behavior; never clear production browser data. Use synthetic two-user records and isolated preview storage.

No live implementation, authentication provisioning, deployment, version increment or cache revision change is part of this design document. Future runtime target remains v1.7.0 MINOR, subject to FINISH and acceptance.
