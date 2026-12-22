# Earlier ten-route survey · December 21, 2026

See [the geographic study](AREA.md) for the current regional decision across 59 numbered routes.

**Recommendation: stop the PeMS-only overlay.** Across ten selected corridors, 585.44 of 822 directional miles qualified on average (71.22%). Even the strongest interval reached only 71.38%. At the proposed 85% target we would need another 113.26 usable miles on average. The owner requires practical regional coverage. The numerical target is provisional.

![Two directional maps with qualifying detectors, estimated spans and gaps](regional.svg)

The map shows one Friday afternoon interval. The table averages all 1,152 five-minute intervals on December 17–20 Pacific. Each mile traveled in each direction counts once within a route. This is a selected route sample, including the Delta highway and bridge approaches, not all Bay Area freeway mileage.

## Trips from Antioch

SR-4 odometer 15–31 through Pittsburg and Antioch averaged 86.08% east and 88.57% west. From 31 toward Stockton through 64, coverage fell to 29.63% east and 29.01% west. Both directions had a roughly 20-mile gap east of Brentwood. Neither SR-160 bridge approach had usable speeds. SR-242 and I-205 also fell short in both directions. Even removing SR-4 and SR-160 entirely leaves 76.60% of 682 directional miles.

## Mileage by direction

Limits use Caltrans State Highway Network odometer miles. Sites count matched mainline detectors. Points are the mean qualifying detections per interval. A point measures zero road miles. Between and Cap are estimated miles between detectors and one-sided extensions respectively. Missing includes unsupported ends. Gap is the longest continuous unavailable stretch seen in any interval. The last column assumes every mapped detector works at once without closures, keeping the same geometric limits.

|Route|Limits|Sites|Points|Between|Cap|Missing|Gap|Mean %|Min %|Max %|All sites %|
|---|---|---|---|---|---|---|---|---|---|---|---|
|4E|0–64|77|39.00|31.09|1.00|31.91|20.13|50.13|50.13|50.13|56.04|
|4W|0–64|81|45.23|29.16|1.80|33.05|20.13|48.37|43.16|48.78|59.01|
|24E|0–13.6|27|16.75|10.08|0.50|3.02|3.16|77.78|73.01|79.37|95.30|
|24W|0–13.6|32|25.75|12.00|0.50|1.10|0.56|91.93|91.93|91.93|94.20|
|80E|0–69.5|144|76.25|54.39|2.00|13.11|4.18|81.14|81.14|81.14|93.45|
|80W|0–69.5|141|83.75|61.47|1.00|7.03|4.20|89.89|89.89|89.89|93.96|
|101N|380–430|130|70.25|47.24|0.50|2.26|1.82|95.48|95.48|95.48|98.93|
|101S|380–430|123|67.46|48.61|0.50|0.89|0.79|98.22|98.22|98.22|99.11|
|160N|0–6|1|0.00|0.00|0.00|6.00|6.00|0.00|0.00|0.00|8.33|
|160S|0–6|1|0.00|0.00|0.00|6.00|6.00|0.00|0.00|0.00|8.33|
|205E|0–13.5|15|9.25|5.13|1.00|7.37|5.91|45.44|43.43|51.45|87.22|
|205W|0–13.5|17|12.00|8.14|1.00|4.36|2.51|67.72|67.72|67.72|88.28|
|242N|0–3.5|9|5.00|1.39|0.50|1.61|1.08|53.96|53.96|53.96|85.25|
|242S|0–3.5|8|5.00|1.66|0.50|1.34|0.80|61.67|61.67|61.67|89.76|
|580E|0–75.7|88|47.00|31.83|4.47|39.40|7.36|47.95|47.95|47.95|73.09|
|580W|0–75.7|87|50.75|36.81|3.56|35.33|8.55|53.33|53.33|53.33|73.46|
|680N|0–70|137|71.50|52.86|2.50|14.64|5.19|79.09|79.09|79.09|95.75|
|680S|0–70|136|66.50|58.34|1.95|9.71|3.54|86.13|86.13|86.13|99.92|
|880N|0–45.2|98|56.00|32.71|1.50|10.99|4.25|75.68|75.68|75.68|99.87|
|880S|0–45.2|101|56.75|36.88|0.87|7.45|6.07|83.51|83.51|83.51|100.00|

## What limits the result

- On average, 559.80 miles lay between qualifying sites, 25.64 were end extensions and 236.56 lacked coverage. All 1,453 matched sites operating perfectly would support an estimated 84.88%. That sensitivity estimate depends on the endpoints and map matching. The 0.12 percentage point difference alone is too small to decide feasibility.
- Weekday peaks (07–09 and 16–18, 96 intervals) averaged 71.19%, other weekday intervals 71.19% and weekends 71.25%. Daily means were 71.25%, 71.14%, 71.25% and 71.25%. The regional range was 70.94–71.38%. Every archive contained all 288 times. Stable archive quality flags cannot prove uninterrupted live delivery.
- December 21 spot checks used [District 4](https://pems.dot.ca.gov/feeds/D4/Data/5min/) files at 06:25, 06:30 and 06:35 and [District 10](https://pems.dot.ca.gov/feeds/D10/Data/5min/) at 06:30, 06:35 and 06:40 Pacific. Last-Modified minus interval end was 525 seconds and 465–466 seconds respectively. Both paired intervals supported 581.78 miles (70.78%) at the later publication time. With a five-minute polling delay, D4 could have just 75 seconds left before 15-minute expiry. These files rotate. No actual multi-day live outage or recovery time was measured.
- This is an optimistic speed-availability screen. It assumes timely delivery and an available free-flow baseline. It masks the known December 20 westbound SR-4 closure conservatively at odometer 22.4–24.1 from the 08:45 through 15:45 intervals inclusive. No complete historical closure stream was available. Unknown closures and stale publications could remove more mileage. Do not use this map for travel decisions.

## Method and reproduction

[PeMS configuration](https://pems.dot.ca.gov/feeds/vds_config.xml) dated December 21, 04:02 Pacific, paired with eight [daily archives](https://pems.dot.ca.gov/feeds/clhouse/) in districts 4 and 10. [Caltrans tenth-mile geometry](https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/SHN_Postmiles_Tenth/FeatureServer/0) is sorted by odometer for the matching numbered route and direction, excluding suffixes. Break at jumps over 320 metres. Snap ML stations within 75 metres, rejecting endpoint projections. Distances follow the SHN odometer, independent of PeMS absolute postmiles. This is approximate at junctions and concurrent routes.

Require positive samples, numeric speed 0–120 mph and at least 50% observed. Zero speed qualifies. Fully imputed and missing rows do not. Connect adjacent qualifying sites up to three miles apart, add at most 0.25 mile at unsupported edges and never cross a known barrier. Sum eligible lengths before dividing by total mileage. Do not average route percentages.

Run from a clean checkout with Node 22.12+ and curl. The manual command downloads about 165 MiB plus geometry to a private temporary directory and prints its location. The result includes the table and regional.svg. Changing public metadata or geometry may change the results. Rolling spot checks are separate from the archive replay. CI uses synthetic tests only.

```bash
cd ~/projects/sailing-gps-map
node --test tools/traffic-survey/*.test.mjs
bash tools/traffic-survey/regional.sh
```

## Alternatives reviewed

[Bay Area 511](https://511.org/open-data/traffic) requires a token and lists events and toll information. It does not establish segment speed coverage. [TomTom flow tiles](https://docs.tomtom.com/traffic-api/documentation/traffic-flow/flow-segment-data) support relative speeds and require an API key. The [pricing page](https://docs.tomtom.com/pricing) listed a free monthly tile allowance at review. A tile allowance alone does not verify regional availability, freshness, display rights on the existing map or permitted caching. No account was opened and no additional coverage is credited. Reconsider only with evidence for the actual gaps.
