# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-25
**Baseline:** gh-pages v1.6.0 at 83656888e9c38ad24ff555ec6df9cf1c7e395c66; Issue #42, draft PR #43, feature/issue-42-navigation-worker. All navigation phases remain together. Homepage policy v1.2.2.
**Prior acceptance:** owner reports both online maps installed, selected view export verified in KV, local deletion preserves KV. Worker 87cfdeaf remains deployed; shared KV and session token unchanged. Owner local state inaccessible.
**Candidate:** Worker list/get/put/delete and duplicate validation at 8770ba08be03355e016ee88c46b0f2a397824ff5, CI 45655466609 and 45655483460 passed. Browser management, feedback, local duplicate validation, file labels and tests added in successor commit; exact successor CI pending verification. Cache app and navigation module 11.25.26.2; index unchanged. Semantic version remains 1.6.0, target 1.7.0 MINOR at FINISH.
**Acceptance pending:** separately authorized Worker update, then Mac/iPhone HTTPS preview https://feature-issue-42-navigation.sailing-gps-map.pages.dev. Duplicate names in existing data preserved; KV eventual consistency limits uniqueness. GPX adapters remain next phase after views acceptance. No merge, Issue closure, release, branch deletion or deployment authorized.
