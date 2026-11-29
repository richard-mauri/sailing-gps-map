# Sailing GPS Map — administrator guide

This is public technical documentation, not a credential store. Never commit actual tokens, registry contents, user identity mappings, or private navigation records.

## Access policy

Public NOAA/USGS maps can be browsed and loaded without authentication. GPS Map 2.3.0 also browses public read-only POIs from SailingGo without a token; those records are transient, not private navigation records. Only the owner publishes or removes public catalog assets through the administrative GitHub/Worker workflow; the app provides no map publishing or remote map deletion controls. Loaded maps may be removed locally by anyone.

Tracks, waypoints and views are private when saved remotely. Guests may create, edit as supported, load, show/hide and remove device-local navigation records without credentials. All remote Browse, Load, Save and Delete operations require a valid individual access token and are scoped to its owner. No public navigation collection or privileged app-wide admin token exists. The owner can inspect KV records in the Cloudflare dashboard using their separate administrator account.

## Credential and record model

The Worker accepts a 64-character lowercase hexadecimal bearer token (32 random bytes). It hashes the literal UTF-8 token string, not the decoded bytes, with SHA-256 and maps the digest to a stable userId using the encrypted NAVIGATION_USERS secret. Records use navigation/v1/users/{userId}/{type}/{UUID} keys in NAVIGATION_DATA, bound to sailing-navigation-data. The digest authenticates; userId identifies the collection. Rotating tokens must retain the same userId. Different people must have different userIds; multiple tokens mapped to the same ID intentionally share one collection. Registry limit: 100 credential entries; userId is 1–64 ASCII letters, digits, underscores or hyphens. Duplicate digests are invalid.

The browser holds a token only in page memory. Reload or Sign Out clears it; loaded records remain. Local storage belongs to the browser profile and origin, not the token: do not assume local records are private from another person using the same browser profile. No automatic synchronization.

## Navigation JSON contract and cutover

Waypoint and track remote values are versioned JSON, with record-type discriminators waypoint and track. All navigation payloads use application/json. Saved views are unchanged. Track compression (#57) introduces version 2 JSON with E7 delta-varint/gzip/Base64 data; new browser remote saves use v2, while the Worker also reads and accepts v1 JSON. Keep the two existing v1 track records intact; no automatic migration, deletion or rewrite. For any older incompatible Worker/client, coordinate the separately authorized upgrade before saving v2; v1-only clients cannot browse a collection with v2 metadata. Verify actual versions and refresh service-worker assets without clearing browser data. Waypoint graphic symbols are resolved from category. The JSON Worker does not read old GPX data; remaining incompatible legacy records fail closed and require separately authorized owner backup/cleanup. Preserve browser-local data, saved views, existing token registry, CORS settings and NAVIGATION_DATA binding. Coordinate compatible Worker/Pages versions and cache refresh; neither cleanup nor production deployment is authorized by development alone. See [API design](NAVIGATION_API_DESIGN.md).

## Resolve incompatible stored records (owner only)

HTTP 409 legacy_record_format means a stored GPX record prevents the new JSON collection from being read or written. Other stored-data conflicts identify unsupported schema, invalid metadata or invalid payload integrity. HTTP 502 remains an actual storage/operation failure. A valid token is not cleared by these errors. Preserve complete original values, keys and metadata offline before owner-authorized cleanup. Do not edit only the value in KV: the checksum and UTF-8 byte count must match the exact JSON bytes. For one-time manual preservation of a track, retain its name and every original coordinate and UTC timestamp as [latitude,longitude,epochMilliseconds] in chronological order; follow the track envelope in API design. If original segment boundaries cannot be represented by timestamp-derived gaps, retain the source separately rather than inventing fixes or times. Validate the converted JSON first. After the owner removes incompatible records, use the ordinary authenticated JSON POST to /navigation/v1/tracks (Content-Type: application/json) to create the converted records; Worker generates UUID, byte count, SHA-256 and metadata. No runtime GPX conversion/import or automatic migration. Verify remote retrieval before discarding backup; no changes to other owner/type records.

## Provision a new user (owner only)

1. Choose a unique, stable, non-identifying userId, and confirm it has never belonged to another user. Keep an encrypted master registry outside GitHub; Cloudflare does not reveal existing secret values. If the full registry is unavailable, stop rather than overwrite it until every existing credential is accounted for. If you know you issued only one credential and still possess its token, recover its original userId from existing KV keys, recompute the digest locally, and verify the token against the existing collection before reconstruction. KV keys alone do not establish which credentials exist. Never change a userId to recover a lost registry.
2. In a private Mac Terminal session, generate the token and digest:

```bash
TOKEN=$(openssl rand -hex 32)
DIGEST=$(printf '%s' "$TOKEN" | shasum -a 256 | awk '{print $1}')
printf 'Access token: %s\nSHA-256: %s\n' "$TOKEN" "$DIGEST"
```

Do not run in a recorded/shared terminal or paste real values into chat, issues, screenshots, logs or source. Deliver the token privately, preferably with a secure password-sharing mechanism. Store only the digest in the registry. Clear shell variables with `unset TOKEN DIGEST` after use; protect terminal scrollback.
3. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) → Workers & Pages → sailing-map-library (Worker, not Pages) → Production → Settings → Variables and Secrets. Preserve the complete existing NAVIGATION_USERS JSON array, append the new entry, and click Rotate and replace the encrypted secret with the entire validated array. Rotate replaces the registry, not just one credential. The standard shasum output includes a trailing dash for stdin; the awk command above extracts only the 64-character digest. Example shape (placeholders, not deployable):

```json
[
  {"userId":"existing-owner","sha256":"<existing-64-character-digest>"},
  {"userId":"sailing-friend-01","sha256":"<new-64-character-digest>"}
]
```

4. Save and deploy the authorized secret configuration using the dashboard's current version/deployment controls. Verify the active version. No Worker source modification, new KV namespace, Pages change or CORS change is needed for provisioning on the production origin. Preserve NAVIGATION_DATA and NAVIGATION_ALLOWED_ORIGINS. Do not deploy an unrelated script version.
5. Ask the friend to open https://gps.themauris.org/, then Info → Settings → Set Access Token. Browse saved tracks/waypoints/views; a new user should see an empty collection. Use a disposable record to test Save, Load and Delete; keep real data untouched.

## Rotation, revocation and recovery

Generate a fresh token and digest using the same procedure. For rotation replace the old digest with the new digest under the same userId (or briefly overlap tokens under that ID if explicitly intended); remove revoked digests from the full registry and deploy the authorized configuration. Verify the old token is rejected and the new one sees the same records. Revocation removes remote access, not KV data or already loaded copies. Never reuse a departed user's ID for another person. Do not delete KV records as part of routine token revocation. A lost token can be replaced without migrating records.

## Verify isolation and troubleshoot

Use two dedicated synthetic users and disposable records only, after separately authorized provisioning. Verify public catalog GET and map download work without a token. Verify unauthenticated and invalid-token navigation GET/POST/PUT/DELETE return 401 (valid route/method); authenticated lists expose only the caller's records, and cross-owner item GET cannot retrieve another owner's payload. Test each of tracks, waypoints and views. Cross-owner DELETE addresses only the caller's prefix and may acknowledge a nonexistent key; verify the actual owner's record survives rather than relying on HTTP status alone. No real user records should be changed. KV eventual consistency may delay lists/revocation propagation; recheck before retrying uncertain writes.

Production origin https://gps.themauris.org is explicitly allowed. New preview origins may receive 403 for private requests unless separately authorized in NAVIGATION_ALLOWED_ORIGINS; do not modify CORS just to review the guide. HTTP 401 indicates rejected credentials; 403 can indicate origin/preflight denial; 503 may indicate missing or malformed registry/binding. Check active Worker version, exact origin and registry validity without exposing credentials. No automatic synchronization or transactional cross-store guarantees.

See [user guide](guide.html), [architecture](ARCHITECTURE.md), [development procedures](DEVELOPMENT.md), and [API design](NAVIGATION_API_DESIGN.md). Source: [Worker](worker/sailing-map-library.mjs) and [browser transport](assets/js/navigation-library.js).

Automated verification: `node --test tests/navigation-worker.test.mjs tests/navigation-library.test.cjs` uses synthetic credentials and in-memory KV, including all three record types, guest rejection, owner isolation, rotation and revocation. This does not verify a live registry or Cloudflare deployment.

Preview cleanup: once a feature is merged and its preview no longer needed, remove its exact origin from NAVIGATION_ALLOWED_ORIGINS with separate owner authorization; preserve other still-needed origins. Production origin is built into the Worker. Revoke disposable test credentials only after acceptance, preserving remaining registry entries and all KV records.
