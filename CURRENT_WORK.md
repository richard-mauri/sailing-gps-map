# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24
**Baseline:** gh-pages v1.3.0, b62458d66c8563a60a9a031667bc25316813c5eb (PR #27; prior exact-head CI #268).
**Active scope:** [Issue #28](https://github.com/richard-mauri/sailing-gps-map/issues/28), branch `feature/issue-28-offline-waypoints`. Homepage merged policy v1.2.2 read. NEXT authorizes implementation and draft PR, not promotion.

**Candidate:** Offline waypoint pins, five categories, GPS marking, inspection/edit/delete, visibility, GPX one/all import/export, bounded validation and merge. New waypoint store and filter separate from existing browser keys. Files: waypoint model/UI scripts, app.js, CSS, index.html, service-worker.js, CI, waypoint tests and affected docs. Runtime version stays 1.3.0 until FINISH authorizes MINOR 1.4.0; preview cache revisions changed for modified assets.

**Owner iPhone report / correction:** Private Browsing first-use import of NOAA and USGS PMTiles failed with a transient error and stuck progress stripe. The same defect existed in merged gh-pages. PMTiles import now clears the loader on all outcomes and reports metadata/header/storage/display failures separately, with persistent error-class/size diagnostics and normal Safari/storage guidance. No storage eviction or migration. Actual Safari storage failure cause remains unverified; retest on preview.

**Verification:** existing regression suite plus waypoint tests; exact PR head and CI run authoritative in PR body. Owner Mac/iPhone secure-context acceptance pending; preview storage separate from production. Actual production saved-track retention remains unverified; never clear site data. No new network dependencies.

**Data safety:** NOAA/USGS archives, localForage maps, existing tracks/drafts/views/settings and SailingGo cache untouched by intended changes. Owner-local tree inaccessible to remote agent; owner checks local work. No production configuration, deployment, tag, release or merge authorized.
