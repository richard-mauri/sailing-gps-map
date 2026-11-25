# Online Navigation Library — unified record API design

Issue #40 design, reconciled with the implemented Saved Views checkpoint in PR #43. Views are implemented and owner-deployed; GPX adapters remain pending. Builds on the verified Cloudflare KV proof of concept in [WORKER_EXPORT_POC.md](WORKER_EXPORT_POC.md). Existing sailing-map-library Worker, NAVIGATION_DATA binding and sailing-navigation-data namespace remain the intended infrastructure. No R2, additional Worker or GitHub navigation-data repository.

## API and record ownership

Keep public /catalog.json and /maps/{id} behavior unchanged. Dispatch navigation paths before the public map method gate. All navigation operations except preflight require authentication. The v1 interface uses the following routes:

| Method | Path | Result |
| --- | --- | --- |
| POST | /navigation/v1/{type} | 201, created record ID and summary |
| GET | /navigation/v1/{type} | 200, owned record summaries and optional opaque next cursor |
| GET | /navigation/v1/{type}/{id} | 200, original single-object JSON or GPX transfer document |
| PUT | /navigation/v1/{type}/{id} | 200, replace owned record with previous checksum guard |
| DELETE | /navigation/v1/{type}/{id} | 204, deletion accepted |

The route type is a strict allowlist: views, waypoints, tracks. Initially enable views only; return 404 for unsupported or not-yet-enabled types, with no KV operation. The same dispatcher, authorization, key construction, listing, retrieval, deletion, error handling and browser transfer module serve all enabled types. Type-specific adapters handle serialization, validation, name extraction, content type, bounds and local import. Do not infer type merely from the payload or trust a client-supplied metadata type.

| Type | Payload | Record granularity | Existing local capacity |
| --- | --- | --- | --- |
| views | sailing-gps-map-saved-views JSON v1 | Exactly one saved view | 100 |
| waypoints | GPX 1.1 | Exactly one waypoint | 500 |
| tracks | GPX 1.1 | Exactly one saved track, preserving valid segments | Twelve tracks, 5000 points per track |

Views retain 64 KiB UTF-8 limit, nonblank name at most 40 characters, finite geographic coordinates and zoom 0–22. GPX adapters must enforce the existing application's field, coordinate, category, timestamp, segment and point validation rules, with separate bounded byte limits established against existing exports before enabling either type. Reject malformed XML, DTDs/external entities, mixed object types and multiple objects; use a safe Worker-compatible parser, not regex-only XML parsing. Do not upload live GPS or active/stopped unsaved recording drafts. Preserve GPX metadata and local import compatibility. Future Export All may explicitly create multiple individual records, reporting partial success; never combine all records into an inseparable archive or assume batch atomicity.

Store the validated UTF-8 transfer document as the KV value, not an extra JSON envelope. Shared server-generated metadata: id (UUID), type, name, format (json/gpx), version (payload format version), createdAt (UTC), size (UTF-8 bytes), checksum (SHA-256 hex of the exact stored bytes). Bound the serialized metadata to KV's 1024-byte limit, including UTF-8 overhead, and reject rather than silently truncate names or metadata. Return metadata in POST/list responses; GET returns original transfer document with adapter-specific Content-Type and no-store. Verify integrity against metadata on retrieval; client may additionally validate the payload before local import. Checksums detect byte-identical content, not semantic duplicates. Duplicate detection is advisory only; no atomic check-then-put or automatic overwrite. Repeated explicit exports create distinct records; no automatic retries of writes. Report uncertain outcomes and offer refresh.

Keys: navigation/v1/users/{serverDerivedUserId}/{type}/{uuid}. Validate canonical UUID path IDs and allowlisted type before building keys; never accept arbitrary KV keys or a client-provided owner prefix. Derive owner from a verified credential and use server-controlled opaque stable user IDs with safe bounded characters. List only the authenticated user's selected type prefix, with bounded page size (e.g. 50); bind opaque pagination cursors to user/type and validate length and integrity before using them. List summaries contain metadata only, not coordinates or GPX payloads. GET and DELETE construct the exact key from authenticated principal, type and ID. Missing GET returns 404; DELETE is idempotent and returns 204 for already absent own keys without disclosing other owners or types. No bulk delete. No endpoint for test/views/ legacy proof-of-concept keys; no migration or automatic deletion.

## Authentication and browser integration

Proposed lightweight credential model for this small deployment: individual high-entropy bearer credentials issued by the owner out of band; server-side credential registry maps token digests to stable user IDs. A Worker secret can hold a small bounded registry initially; never store raw credentials in public source, KV navigation records, URLs or logs. Compare digests using constant-time comparison where supported. Reject missing, invalid, revoked or malformed credentials with 401. Revocation/rotation must preserve stable user identity. Ordinary users are distinct from the administrator; no shared admin credential or implicit cross-user access. This is a proposed model requiring owner approval and implementation review; do not silently reuse the proof-of-concept token. Consider existing suite authentication only if it can be verified without exposing unrelated services or credentials. Disable or isolate the legacy test route before real records are enabled.

Browser prompts for individual credential when needed; keep it in memory for the current session only, no localStorage, service-worker cache, or automatic transmission at startup. Explicit sign-out clears it. Fetch uses HTTPS, credentials omit, redirect error, no-store; never send token to an unapproved origin. CORS allowlist exact production origin https://gps.themauris.org and explicitly approved test origins only. OPTIONS on recognized navigation paths returns 204 for allowed Origin/method/headers (Authorization, Content-Type); reject unknown origins. Return matching Access-Control-Allow-Origin and Vary: Origin on allowed-origin successes and errors. Permit POST, GET, DELETE as applicable to path; no wildcard for private endpoints. Requests without Origin (authorized dashboard/CLI) still require credentials. Origin is not authorization.

## UI and deletion semantics

For each enabled type, the local selector and controls remain independent of the online selector. Saved Views is the first UI adapter. Add Export Online for selected local view; confirmation identifies selected record and destination. Load Online Views explicitly fetches owned list; Import Online retrieves the selected record and uses the corresponding existing local merge validation/capacity/duplicate rules; never replace local records silently. Delete Online identifies selected remote record by name and ID, requires explicit confirmation, then sends DELETE for that ID. Disable repeat actions while pending; cancellation before sending leaves remote data unchanged. After successful deletion, acknowledge it and query the Worker again on explicit management reopening. Local deletion is independent by default; optional combined deletion requires an unchecked-by-default opt-in, a unique exact local match, successful online deletion and an unchanged local snapshot. Never alter map position/GPS as a side effect of transfer. Local Delete never touches online storage. An error leaves local data untouched; do not optimistically claim success before server acknowledgment.

## KV consistency and errors

KV is eventually consistent; creation or deletion may not immediately appear in lists or reads at other locations. A 201 or 204 acknowledges a completed KV operation, not global visibility. UI explains possible delay; each management opening fetches the Worker directly. Owner rejected session reconciliation and database migration. No check-then-put uniqueness guarantee or transactional quota claims. Immutable server-generated IDs avoid overwrite races. Bound request size, list page size and UI response parsing; evaluate practical per-user quotas and account-level free limits before production. Handle 400 malformed payload/ID, 401 auth, 403 disallowed origin, 404 missing record, 405 method, 413 size, 415 media type, 429 quota/rate limit if enforceable, 502 storage error, 503 missing configuration. Responses must be no-store and must not leak keys, tokens, stack traces or another owner's information. No background sync, telemetry, automatic eviction, or deletion of unrelated data. Owner explicitly approved shared preview KV for single-user testing; do not change bindings. Rotate any partially exposed credentials.

## Implementation order and acceptance

1. Implement and test Worker authorization, CORS and POST first with synthetic records; preserve map routes. Owner separately authorizes dashboard changes/deployment.
2. Implement selected Saved View Export Online in a scoped browser PR; verify Mac and iPhone Safari HTTPS preview, no automatic startup requests, cancel/offline/error cases, and KV contents.
3. Implement authenticated list and retrieval and explicit online deletion, then browser list/import/delete controls. Verify cross-user access rejection for list, get and delete, invalid IDs and cursors, repeated delete, storage failure, eventual consistency and explicit confirmation. Confirm local counterpart survives online deletion and remote counterpart survives local deletion.
4. Extend the shared API and browser module with waypoint and track adapters in separately authorized follow-up work. Validate one-object GPX round trips, metadata fidelity, wrong-type payloads and IDs, cross-type cursor rejection, independent local/online deletion and maximum-size tracks. No changes to existing views routes or KV keys needed.
5. Regress NOAA/USGS catalog, HEAD and full download/install/offline operation, all existing local JSON/GPX transfer and GPS behavior; never clear production browser data. Use synthetic two-user records and isolated preview storage.

The historical design is superseded where necessary by the implemented views contract and owner decisions. GPX implementation is authorized in the same PR, with one combined Worker deployment after CI. Future runtime target remains v1.7.0 MINOR, subject to FINISH and acceptance.

## Implemented views refinements
POST rejects identical or normalized-name conflicts; PUT preserves UUID and checks prior checksum, subject to KV eventual consistency. List scans bounded pages (up to 2,000 records), not client cursor pagination. Browser uses explicit Export Online and unchecked Save online also, saves locally first, checks online eligibility and requests explicit replacement. Import is disabled for duplicates, conflicts or capacity. GET checksum verification and optional combined deletion protect local data. GPX types should follow these interaction patterns.


Current user-facing terminology supersedes historic Import/Export labels: Load updates browser storage, Save updates remote storage, Remove affects loaded records, Delete affects saved records, and Show/Hide affect display. Replace is the explicit confirmation for a changed saved record. API and storage contracts are unchanged.
