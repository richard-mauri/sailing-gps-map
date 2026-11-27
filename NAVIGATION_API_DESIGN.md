# Navigation API design — Issue #54

Current development contract: shared authenticated Worker and browser transport for views, waypoints and tracks. Existing sailing-map-library Worker, NAVIGATION_DATA binding and sailing-navigation-data namespace; no new service, namespace or data store. Baseline v1.9.1 until explicit FINISH. Breaking waypoint/track payload change; no GPX readers, writers, fallback or migration.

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

All three types use application/json, UTF-8 and exact-byte SHA-256. Version is numeric 1. Waypoint/track envelopes reject unknown/missing fields and wrong discriminators. Each value contains exactly one logical record.

```json
{"format":"waypoint","version":1,"waypoint":{"id":"550e8400-e29b-41d4-a716-446655440000","lat":38.035,"lon":-121.885,"name":"Example Anchorage","category":"anchorage","notes":"Example waypoint","created":"2026-11-27T15:00:00.000Z"}}
```

Waypoint ID: stable local 1–80 ASCII letters/digits/underscore/hyphen. Geographic finite coordinates, nonblank name at most 80 characters, notes at most 1000, UTC ISO timestamp validated against calendar date. Fixed category keys anchorage, fishing, hazard, marina, general; labels/graphics/colors defined in browser category lookup, not transmitted. Legacy local records with symbol remain readable without automatic rewrite; new/edited and remote records omit it. Local gpsWaypoints collection {version:1,records:[...]} and limit 500 unchanged. Remote limit 65,536 UTF-8 bytes.

```json
{"format":"track","version":1,"track":{"name":"Example Sailing Track","points":[[38.035,-121.885,1795791600000],[38.036,-121.886,1795791630000]]}}
```

Track name nonblank at most 60 characters, 1–5000 exact coordinate/timestamp triples, finite geographic coordinates, positive integer epoch milliseconds within JS Date range, nondecreasing timestamps. Preserve order and all fixes; gap geometry, observed mileage and duration derived from samples. Remote limit 2,000,000 bytes; local gpsSavedTracks limit 12 unchanged. No upload or mutation of active/stopped unsaved gpsTrackDraft.

```json
{"format":"sailing-gps-map-saved-views","version":1,"views":[{"name":"Example View","lat":38.035,"lng":-121.885,"zoom":14}]}
```

Views retain existing contract: one view per remote record, nonblank name at most 40 characters, finite geographic coordinates, zoom 0–22, 65,536 bytes, local namedMapViews limit 100.

## Metadata, validation and conflicts

Store validated original bytes; server-generated metadata id, type, name, format (json), version (1), createdAt, size, checksum, plus waypointId for waypoint records to enforce duplicate stable identity across names. Metadata serialized UTF-8 <=1024 bytes. List scans only authenticated owner/type prefix, up to twenty pages of 100; fail closed on invalid metadata or unsupported legacy format. Known stored-data conflicts return HTTP 409 with an allowlisted code: legacy_record_format (GPX metadata), unsupported_record_schema (unknown format/version), invalid_record_metadata (invalid identity or metadata), invalid_stored_record (payload integrity/validation). No partial or silently filtered lists, no writes on conflict. Actual KV failures remain HTTP 502; unexpected write failures retain uncertain-write guidance. GET verifies metadata type/version, size, checksum, payload validity and name; waypoint identity must also match waypointId. Browser verifies returned metadata, media type, size, exact checksum and strict UTF-8 before type-specific parsing. No automatic retry after uncertain writes.

Names compared trimmed and case-insensitively. POST conflicts with same-name record (identical or name_conflict), ambiguous duplicates (duplicate_names), or reused waypointId under another name (duplicate_id). Semantic waypoint equality includes stable ID and all seven fields; track equality includes ordered triples. PUT preserves remote UUID, requires same normalized name, no other conflicting names or waypoint IDs, matching previous checksum and changed payload. Existing explicit replacement can intentionally replace a same-name record with a different local waypoint ID; it never happens automatically. KV is eventually consistent and does not supply atomic check-then-put, so conflict checks are best effort. No automatic overwrite, eviction or sync.

## Authentication and UI

Individual 64-lowercase-hex bearer tokens held only in browser memory; Worker SHA-256 registry maps digest to stable userId. Exact HTTPS CORS allowlist with production origin; no changes to registry, credentials or binding. Guest local functionality and public maps remain available. Remote Save, Browse, Load, Delete explicit; local Save also persists locally first, optional combined removal requires unique exact match and confirmation. Local snapshots guard against stale writes. No manual navigation file picker/download. See [administrator guide](ADMIN_GUIDE.md).

## Verification and promotion

Synthetic isolated tests cover CRUD, owner isolation, guest rejection, rotation/revocation, strict schema and payload limits, duplicate names/IDs, checksums, legacy XML rejection and public maps. Exact-head CI and separate Mac/iPhone acceptance required. Existing remote GPX records are not converted; owner separately removes them before cutover. Coordinate compatible Worker and Pages versions, cache refresh and old-client incompatibility before promotion; gh-pages merge may automatically publish Pages. No live deletion, configuration, deployment, merge, tag or release without applicable explicit owner authorization. Proposed MAJOR at FINISH, not during NEXT. Future SailingGo POI service is out of scope.
