# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-25
**Baseline:** merged gh-pages v1.7.0 at 2b7dd8a85253d88b3dff1cd3719776dde452410e (PR #43); Homepage policy 1.2.2. Issue #44, feature/issue-44-user-guide.
**Scope:** Owner NEXT authorizes standalone guide, separate ADMIN_GUIDE.md, Learn More new-tab link, offline precache, documentation reconciliation and regression check. Public maps browse/load without token; owner alone publishes/deletes public map assets administratively. Guests can use loaded navigation records; remote Browse/Load/Save/Delete of tracks/waypoints/views require individual token mapped by digest to stable userId. Admin dashboard access separate. No public sharing or Worker/config/data change.
**Version:** runtime 1.7.0, PATCH 1.7.1 anticipated at FINISH. Cache app 11.25.26.20; guide 11.25.26.1.
**Verification:** PR #45; initial candidate fe0c75a failed both CI runs (45720608481 and 45720617942) on obsolete Learn More fork-link assertion. Corrected assertion retains new-tab/security/class checks and adds guide/admin files to CI inventory. Exact corrected candidate and CI recorded in PR. Owner Mac inaccessible; final Safari/offline acceptance and live two-user tests unverified. New preview origin may reject private API; do not change CORS for guide testing. Preserve existing browser data and credentials. No merge, deployment, release or tag authorized.
