# Freeway detector coverage · Phase 1

**December 21 regional decision.** [Ten-corridor study, map and reproduction steps](REGIONAL.md). Recommend stopping the PeMS-only overlay. The earlier pilot and Worker notes below are historical.

**The SR-4 preview uses historical directional lines. Live speeds remain disabled.** The December 17–18, 2026 archives show 29 fully observed stations per sampled interval across both directions of SR-4. Some are separated by more than three miles. SR-24 has the best spacing for a future short-segment trial. No corridor warrants a continuous line across the entire pilot. Omit SR-160 at the Antioch Bridge.

[View the 371 station points](pilot.geojson) · [Sample console output](sample.txt) · [Issue #76](https://github.com/richard-mauri/sailing-gps-map/issues/76)

## What was measured

Caltrans [PeMS](https://pems.dot.ca.gov/) station data, Districts [4](https://pems.dot.ca.gov/feeds/clhouse/d04/2026/12/text/station_5min/) and [10](https://pems.dot.ca.gov/feeds/clhouse/d10/2026/12/text/station_5min/). Two weekdays, 576 five-minute intervals, 3,147,264 district rows. Join station ID to the [December 20 VDS configuration](https://pems.dot.ca.gov/feeds/vds_config.xml), checking district, route, direction and ML (mainline). Approximate postmile limits are in survey.mjs. I-580 extends from Airway Boulevard toward Tracy with I-205 counted separately. SR-160 covers the approach and bridge area. NAD83 coordinates are used directly for visual inspection only. Overlapping directions can obscure one another.

Green points had full observations in every interval over both days, amber in some, gray in none. These colors measure data availability, never congestion. A fully observed speed requires a numeric 0–120 mph, positive sample count and 100% observed. Partial means some lane points were imputed. Imputed means 0% observed. PeMS can publish a plausible speed even when the entire reading is imputed.

| Direction | Mapped | Fully observed per interval | Fully imputed % | Largest mapped gap (mi) | Largest fully observed gap (mi) |
|---|---:|---:|---:|---:|---:|
| SR-4 E | 38 | 14 | 47.4 | 1.16 | 3.12 |
| SR-4 W | 37 | 15 | 48.6 | 1.26 | 2.76 |
| SR-24 E | 27 | 14 | 35.2 | 1.33 | 1.77 |
| SR-24 W | 32 | 23 | 12.5 | 1.11 | 1.71 |
| SR-160 N | 1 | 0 | 100 | — | — |
| SR-160 S | 1 | 0 | 100 | — | — |
| I-205 E | 15 | 9 | 26.7 | 2.38 | 6.42 |
| I-205 W | 15 | 10–11 | 26.7 | 2.38 | 3.00 |
| I-580 E | 23 | 11 | 34.8 | 4.40 | 4.90 |
| I-580 W | 24 | 12 | 37.5 | 4.52 | 7.37 |
| I-680 N | 78 | 29–30 | 45.5 | 1.10 | 7.18 |
| I-680 S | 80 | 21–22 | 48.8 | 0.93 | 7.16 |

Windows are 07–09, 12–14 and 16–18 Pacific local time, end exclusive. Missing and invalid speeds were both 0% within each window. See sample output for all three sets of counts and rates in that order. I-205 west lost one fully observed site in some evening intervals. Gaps are internal absolute postmile differences between neighboring stations, excluding uncovered ends. A dash means fewer than two points. Two days cannot establish long-term reliability.

## Rolling data decision

All 371 pilot IDs were present at 06:20, 06:30 and 06:40 on December 20. The [D4](https://pems.dot.ca.gov/feeds/D4/Data/5min/) and [D10](https://pems.dot.ca.gov/feeds/D10/Data/5min/) files each have one timestamp followed by 3,905 and 1,559 rows respectively. HTTP Last-Modified minus assumed interval end was 520 seconds in D4 and 460 seconds in D10 in all three captures. This estimates publication delay, excluding polling and delivery. The six matched snapshots support Pacific interval starts, consistent with the [PeMS archive definition](https://pems.dot.ca.gov/). A five-minute refresh can add nearly another five minutes. As an initial trial hide data older than 15 minutes from interval end and show the measurement time. The SR-4 prototype now uses directional lines and a three-mile interpolation limit. The disabled Worker and browser use the 15-minute expiry from interval end. I-205, I-580 and I-680 should stay point-only until geometry is checked.

On December 21 all 30 comparisons passed against the original December 20 reference.json. The 11-field rolling layout is inferred from matched data. Fields 2, 3, 4 and 10 matched [archive](https://pems.dot.ca.gov/) columns 10, 11, 12 and 8 directly (flow, occupancy, speed in mph and samples). Each of three captures included 334 D4 and 37 D10 stations.

Rolling field 11 initially failed all six comparisons against column 9. The archive rounds observed percentage to a whole number. Rolling records retain tenths. For each of the eight five-field lane groups, count populated lanes including zero samples and sum their observation flags. Divide by the populated count and multiply by 100. Require whole-percent rounding to agree with column 9, then compare the one-decimal result with the saved fingerprint. For example, two observed lanes out of three yield 67 in the archive and 66.7 in the rolling feed. Precision affected 39 of 1,113 station intervals. No tolerance or reference changes were used. Unknown flags, inconsistent totals and missing lane evidence fail verification.

### Provider terms

Reviewed December 21, 2026. [PeMS](https://pems.dot.ca.gov/) and [Caltrans Conditions of Use](https://dot.ca.gov/conditions-of-use) generally allow reuse of state information subject to applicable law and exceptions for protected and third-party material. [LCS](https://cwwp2.dot.ca.gov/lane-closure.html) explicitly offers free HTTPS application integration and five-minute updates. Neither publication cadence nor a free download defines a polling quota. No specific numeric PeMS polling limit or shared-cache authorization was found in those pages. Review current conditions before operating the service. Technical questions can go to pems.support@dot.ca.gov. No contact was made.

Credit Caltrans PeMS, Caltrans LCS and OpenStreetMap contributors. Preserve timestamps and estimates. Use demand-driven requests and shared five-minute reuse of normalized data. Keep raw files and user information out of Worker storage. The live path remains disabled.

## Repeat from the project root

Use Node 22+, Bash and curl. No package install. The default survey downloads about 86 MB into a new private temporary directory and prints its location. Named rolling files rotate quickly. Rerun if one expires. Daily files and the station configuration may change. Use complete 288-interval days outside daylight-saving transitions.

```bash
cd ~/projects/sailing-gps-map
node --test tools/traffic-survey/survey.test.mjs
bash tools/traffic-survey/collect.sh
```

Run `node tools/traffic-survey/verify.mjs` for the December 20 comparison. It uses curl to fetch just the two daily archives into temporary storage and deletes its copies on exit. It uses the committed pilot.geojson station IDs (334 in D4 and 37 in D10) so later VDS inventory changes or expired rolling URLs cannot change the sample. It checks the three original timestamps in each district against reference.json, using the same archive parser and normalized fingerprints as the survey.

Exit 0 requires matches for all five candidate columns at all six timestamps with complete pilot station coverage. Exit 2 means a daily file returned HTTP 404 and no comparison failed. Exit 1 indicates an error or mismatch, including when the other district is pending. Review differing columns for corrections, station changes or schema changes. Matching samples alone do not confirm future feed stability, distribution terms or the timestamp convention. This check does not activate live traffic.

To replay locally, use `node tools/traffic-survey/survey.mjs INPUT_DIR NEW_OUTPUT.geojson`. Preserve file modification times with curl -R, use the filenames from collect.sh, and include reference.json for historical comparisons. The output .geojson.json sidecar contains new and prior fingerprints. Keep raw downloads outside the repository.

## Phase 5 incident survey · December 20, 2026

Use [Caltrans LCS](https://cwwp2.dot.ca.gov/lane-closure.html) first for mapped closures and construction. The free district feeds update every five minutes and include planned work. The test request used no key. No separate request quota was verified. The staged Worker shares normalized results across clients.

The [D4 JSON](https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json) snapshot modified at 13:48:17 Pacific had 416 entries. Of four SR-4 records, three were unstarted eastbound work (one lane and two ramps). The fourth, T4TA log 1, recorded at 13:43:01, reported a full westbound mainline closure for a CHP investigation from Loveridge Road to Railroad Avenue in Pittsburg. The start flag was timestamped 08:49:44 with no end or cancellation and an indefinite end. [Highway conditions](https://roads.dot.ca.gov/?roadnumber=4) at 13:42 also reported a westbound collision closure at Railroad. These links change over time.

The incident endpoints projected to 12,221 and 14,273 m along the westbound OSM path, with errors of 0.28 and 3.94 m. The eastbound path was also within 39 m. Require explicit direction. Read [status fields](https://cwwp2.dot.ca.gov/documentation/lcs/lcs-field-description.htm) 1097 (started), 1098 (ended) and 1022 (cancelled). A planned time, ramp closure or partial lane restriction alone cannot establish a full mainline closure. The development tool flags records aged 15 minutes or more for review. This trial threshold needs operational validation. An absent report, an empty feed or a missed refresh cannot establish clearance.

| Additional source | Evidence and limits | Recommendation |
|---|---|---|
| [CHP incidents](https://media.chp.ca.gov/) and [XML](https://media.chp.ca.gov/sa_xml/sa.xml) | Public XML fetched without a key, modified 13:48:41 Pacific. Some logs have coordinates, but the 07:14 westbound Loveridge alert was free text in a media log with 0:0 coordinates. The page refreshes every minute. XML quota, reuse conditions, completeness and clearance semantics remain unverified. | Use for corroboration. Avoid drawing an extent from text or a single point. |
| [Bay Area 511](https://511.org/open-data/traffic) and [specification](https://511.org/media/6444/show) | Active and planned events, closure geometry, direction and update fields. WZDx can map both directions to undefined. Requires token, default 60 calls per hour. One region-wide request every five minutes costs 12 per hour before pagination and retries. No authenticated request or clearance transition tested. | Evaluate next for crash markers. Keep credentials on the server and enforce a shared quota across edge locations. |

Run the offline fixture and optional public snapshot check from the project root. Snapshot results vary. The default command prints SR-4 classifications, times and distances. It never writes to the app.

```bash
node --test tools/traffic-survey/closures.test.mjs
curl --fail --silent --show-error --max-time 30 \
  https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json |
  node tools/traffic-survey/closures.mjs
```

### Check for an explicit end

The [normalized reference](closure-reference.json) captures T4TA as reported at 13:43:01 Pacific on December 20, 2026. The 14:48:02 report matched the same westbound closure with the same 08:49:44 start. Among 416 D4 records, 25 had a 1098 end timestamp between their confirmed start and publication, including older events. The December 21 05:08:01 Pacific D4 publication matched the saved event and explicitly reported an end at 15:48:15 Pacific on December 20. A later missing record remains unknown for that query. The offline test retains the observed transition.

From the project root, compare a later publication without saving raw feeds.

```bash
curl --fail --silent --show-error --max-time 30 \
  https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json |
  node tools/traffic-survey/closures.mjs --compare
```

Output times are UTC. Exit 0 reports either closed or ended for this event only. Check the state and publication time. An unchanged timestamp is a repeat. Exit 2 means unknown, including missing, stale or conflicting evidence. Invalid input or a failed read exits 1. An ended event cannot establish that every lane is open or supply fresh speeds. No browser, Worker or scheduled process runs this check.

The regression uses synthetic free-flow speeds. The offline followClosure helper compares one confirmed event with the next surveyed snapshot. Match the event index, confirmed start, direction and endpoint names. For an end, also match the full mainline classification and projected distances. Require a fresh ended report with a 1098 timestamp after the previous confirmation and no later than publication. Missing, cancelled, ambiguous or stale evidence keeps the speed barrier with unknown status. One verified transition does not establish how reliably ended reports are retained. The single-snapshot command does not track state. Partition by direction and closure boundaries before interpolation and clip outer caps at each boundary. The historical preview draws a separate closure symbol and line. Production work still needs a confirmed-clearance policy, feed health and age indicators, and handling of ambiguous or conflicting reports. Require fresh reliable speeds following clearance. Never present the archived sample as current.
