# Navigation API design — Issues #54 and #57

Current navigation contract (introduced in 2.0.0; extended compatibly in 2.4.0): shared authenticated Worker and browser transport for views, waypoints and tracks. Existing sailing-map-library Worker, NAVIGATION_DATA binding and sailing-navigation-data namespace; no new service, namespace or data store. MAJOR from v1.9.1 under owner-authorized FINISH of PR #55; exact integration evidence in that PR. Breaking waypoint/track payload change; no GPX readers, writers, fallback or migration.

## Routes

| Method | Path | Result |
|---|---|---|
| GET | /navigation/v1/{type} | 200, owned metadata list |
| POST | /navigation/v1/{type} | 201, created metadata |
| GET | /navigation/v1/{type}/{id} | 200, exact original JSON bytes |
| PUT | /navigation/v1/{type}/{id}?checksum={previous} | 200, replacement metadata |
| DELETE | /navigation/v1/{type}/{id} | 204, idempotent owner-scoped deletion |

Type allowlist: views, waypoints, tracks. Path IDs are canonical UUIDs. Keys: navigation/v1/users/{serverDerivedUserId}/{type}/{UUID}. No client-supplied owner, arbitrary key, bulk delete or cross-type operation. Public catalog and map streaming remain independent and unauthenticated.

## Payloads

All three types use application/json, UTF-8 and exact-byte SHA-256. Version is numeric 1 for waypoints and views, and 1, 2 or negotiated 3 for tracks. Browser-created remote tracks use version 2 unless diagnostic history is explicitly included and writes are enabled. Waypoint/track envelopes reject unknown/missing fields and wrong discriminators. Each value contains exactly one logical record.

```json
{"format":"waypoint","version":1,"waypoint":{"id":"550e8400-e29b-41d4-a716-446655440000","lat":38.035,"lon":-121.885,"name":"Example Anchorage","category":"anchorage","notes":"Example waypoint","created":"2026-11-27T15:00:00.000Z"}}
```

Waypoint ID: stable local 1–80 ASCII letters/digits/underscore/hyphen. Geographic finite coordinates, nonblank name at most 80 characters, notes at most 1000, UTC ISO timestamp validated against calendar date. Fixed category keys anchorage, fishing, hazard, marina, general, boat_ramp, marine_fuel, pumpout, restaurant, coffee, grocery, fuel, ev_charging, parking, lodging; labels/graphics/colors defined in browser category lookup, not transmitted. The native adapter retains recognized provider keys or maps a valid unknown key to general at its pure conversion boundary; original key appended to notes when space permits. The online POI transport accepts only known provider keys and holds transient read-only records; it does not import or Save them. Unknown persisted categories remain invalid. No envelope version or KV namespace change; coordinate Worker-first rollout and browser refresh before saving added categories. Legacy local records with symbol remain readable without automatic rewrite; new/edited and remote records omit it. Local gpsWaypoints collection {version:1,records:[...]} and limit 500 unchanged. Remote limit 65,536 UTF-8 bytes.

```json
{"format":"track","version":1,"track":{"name":"Example Sailing Track","points":[[38.035,-121.885,1795791600000],[38.036,-121.886,1795791630000]]}}
```

Track name nonblank at most 60 characters, 1–5000 exact coordinate/timestamp triples, finite geographic coordinates, positive integer epoch milliseconds within JS Date range, nondecreasing timestamps. Preserve order and all fixes; gap geometry, observed mileage and duration derived from samples. Remote limit 2,000,000 bytes; local gpsSavedTracks limit 12 unchanged. No upload of active/stopped unsaved gpsTrackDraft. Version 2.4.0 adds optional browser-local diagnostic history to draft and loaded track records and supports optional cloud history in negotiated v3 envelopes; unselected saves remain v2.

### Track version 2 (points-only online saves)

Envelope shape (illustrative data placeholder, not a valid payload):

```json
{"format":"track","version":2,"track":{"name":"Example Sailing Track","pointCount":2,"encoding":"e7-delta-varint+gzip+base64","data":"<canonical standard Base64 gzip bytes>"}}
```

Exactly these fields; pointCount integer 1–5000, same name restrictions. First convert finite lat/lon to signed E7 integers using JavaScript Math.round(value * 10000000), including ties toward positive infinity and normalization of negative zero. Latitude integer range ±900,000,000; longitude ±1,800,000,000. Latitude resolution ~1.1 cm; maximum latitude rounding error ~5.6 mm (longitude distance depends on latitude). Original local coordinates are not rewritten. All timestamps retain exact integer milliseconds (1 to 8,640,000,000,000,000), nondecreasing. Encode triples in original order: initialize previous lat, lon, time to zero, then for every point write signed lat delta, signed lon delta, and unsigned time delta. Signed coordinate deltas use ZigZag mapping n >= 0 ? 2*n : -2*n-1. Encode each resulting nonnegative integer as canonical little-endian base-128 unsigned varint (7 payload bits, high continuation bit; minimal length). No bitwise truncation: max ZigZag coordinate deltas 3,600,000,000 and 7,200,000,000; time delta up to safe JS Date max. Decode exactly pointCount triples with no trailing decoded bytes. Maximum 5+5+8 = 18 bytes per point, 90,000 bytes total. Native gzip compression and standard padded Base64, with canonical alphabet/padding verified; native decompression verifies stream integrity and gzip header/ISIZE checked against total decoded size. Decoder streams output with count-dependent byte bound before accepting it; reject overflow, truncation, nonminimal integers, invalid geographic or time values, wrong encoding/count, corrupt gzip, malformed schema and oversized wire data (2 MB).

The API accepts v1 and v2 JSON tracks, including explicit v1 POST/PUT for compatible callers; the browser writes v2 for points-only saves or negotiated v3 with explicitly included history. Existing stored v1 payloads and local tracks/drafts remain readable without migration. The server stores the exact submitted JSON bytes and metadata version equals the envelope; returns identical bytes on GET. Decoded coordinate arrays are used only after validated retrieval. V2 has centimeter-scale quantization, not full original float precision; exact millisecond timestamps and every fix preserved. Gzip and Base64 are reversible. Semantic comparison uses exact decoded triples; in browser Save and read-only Manage Tracks matching, compare a local track quantized to E7 against an existing v2/v3 copy and separately compare diagnostic history. Existing v1 comparison remains exact; combined deletion always requires exact equality, never merely rounded equality. An already-saved v1 record is not automatically recompressed. No encoding in live GPS/draft/rendering loops. V1-only clients fail closed on v2 metadata; deploy compatible Worker/client together and refresh cached browser assets.

```json
{"format":"sailing-gps-map-saved-views","version":1,"views":[{"name":"Example View","lat":38.035,"lng":-121.885,"zoom":14}]}
```

Views retain existing contract: one view per remote record, nonblank name at most 40 characters, finite geographic coordinates, zoom 0–22, 65,536 bytes, local namedMapViews limit 100.

## Optional cloud diagnostic history (Issue #64)

The 2.4.0 API accepts v1/v2 and negotiated v3 with explicit global write enablement. Shared helpers encodeWithDiagnostics and decodeWithDiagnostics extend the same shared browser/standalone Worker codec for an explicit version-3 envelope: format track, version 3, unchanged v2 track object, diagnostics object with exactly version:1, encoding:"json+gzip+base64", eventCount (entry count), data. Canonical UTF-8 JSON history is the same normalized local version-1 events/omitted schema. Bounds: <=2000 events, <=256 KiB decoded, <=360000 Base64 characters, <=2 MB overall wire. Canonical Base64, gzip integrity/ISIZE and strict UTF-8; validate known significant events, IDs, timestamps, counts, allowed fields and normalized JSON. Strict helper rejects malformed history; tolerant helper returns valid decoded points with diagnosticsUnavailable when only history fails. Invalid points or invalid top-level envelope fail. v1/v2 decode remains unchanged. No new dependency or routine recording/transport work.

The 2.4.0 client adds diagnostics=1 query to authenticated track routes; only an exact single parameter negotiates v3. GET list returns trackDiagnostics boolean to negotiated clients. New v3 POST/PUT require negotiation and exact NAVIGATION_ENABLE_TRACK_DIAGNOSTICS=1, default off; v1/v2 writes continue. Reads remain available with writes off. V3 metadata has pointSize/pointChecksum for canonical v2 projection of the original track object. Legacy list/get expose projection metadata/bytes; legacy mutations of v3 records return 409 diagnostic_client_required. Modern reads return exact original bytes with integrity validation, tolerant optional history; strict writes reject malformed history. Explicit replacements compare points plus diagnostic history, preserve checksum guards, warn before removing saved history, and combined deletion requires exact history too. No new KV keys or user/credential changes. Once v3 exists, do not roll back to an older Worker that cannot read it: disable writes instead, retain compatible Worker and back up records before separately authorized migration. No live deployment/write authorized.

## Metadata, validation and conflicts

Store validated original bytes; server-generated metadata id, type, name, format (json), version (matching envelope; 1, 2 or 3 for tracks, 1 otherwise), createdAt, size, checksum, plus waypointId for waypoint records to enforce duplicate stable identity across names. Metadata serialized UTF-8 <=1024 bytes. List scans only authenticated owner/type prefix, up to twenty pages of 100; fail closed on invalid metadata or unsupported legacy format. Known stored-data conflicts return HTTP 409 with an allowlisted code: legacy_record_format (GPX metadata), unsupported_record_schema (unknown format/version), invalid_record_metadata (invalid identity or metadata), invalid_stored_record (payload integrity/validation). No partial or silently filtered lists, no writes on conflict. Actual KV failures remain HTTP 502; unexpected write failures retain uncertain-write guidance. GET verifies metadata type/version, size, checksum, payload validity and name; waypoint identity must also match waypointId. Browser verifies returned metadata, media type, size, exact checksum and strict UTF-8 before type-specific parsing, and requires a track envelope version matching metadata. No automatic retry after uncertain writes.

Names compared trimmed and case-insensitively. POST conflicts with same-name record (identical or name_conflict), ambiguous duplicates (duplicate_names), or reused waypointId under another name (duplicate_id). Semantic waypoint equality includes stable ID and all seven fields; track equality includes ordered triples and canonical optional diagnostic history. PUT preserves remote UUID, requires same normalized name, no other conflicting names or waypoint IDs, matching previous checksum and changed payload. Existing explicit replacement can intentionally replace a same-name record with a different local waypoint ID; it never happens automatically. KV is eventually consistent and does not supply atomic check-then-put, so conflict checks are best effort. No automatic overwrite, eviction or sync.

## Authentication and UI

Individual 64-lowercase-hex bearer tokens held only in browser memory; Worker SHA-256 registry maps digest to stable userId. Production HTTPS origin fixed; the 2.4.0 Worker source replaces the deployed per-origin list with canonical HTTPS GPS Map Pages aliases (positive Issue number, exact project, <=63-byte DNS label) only when NAVIGATION_ENABLE_CANONICAL_PREVIEWS is exactly 1 after owner trust verification. Otherwise production-only browser CORS, including invalid setting values. Originless authenticated CLI unchanged; exact reflected Origin, no credentialed CORS, no-store and existing method/header checks. Old NAVIGATION_ALLOWED_ORIGINS ignored by the 2.4.0 Worker source; retain deployed config for rollback. No changes to registry, credentials or binding. CORS does not authenticate or establish deployment trust; see ADMIN_GUIDE.md for owner-only gate and revocation. Guest local functionality and public maps remain available. Remote Save, Browse, Load, Delete explicit; local Save also persists locally first, optional combined removal requires unique exact match and confirmation. Local snapshots guard against stale writes. No manual navigation file picker/download. See [administrator guide](ADMIN_GUIDE.md).

## Verification and promotion

Synthetic isolated tests cover CRUD, owner isolation, guest rejection, rotation/revocation, strict schema and payload limits, duplicate names/IDs, checksums, legacy XML rejection and public maps. Exact-head CI and separate Mac/iPhone acceptance required. Incompatible legacy GPX records fail closed; any remaining owner-only backup and cleanup is separately authorized, never automatic. Coordinate compatible Worker and Pages versions, cache refresh and legacy-client projection compatibility before promotion; gh-pages merge may automatically publish Pages. No live deletion, configuration, deployment, merge, tag or release without applicable explicit owner authorization. MAJOR v2.0.0 for the breaking transport change, authorized at FINISH. The separate public read-only SailingGo POI service is documented in POI_BROWSER_PLAN.md; it does not change this private Worker contract.
