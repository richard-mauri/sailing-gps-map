# Napa to Monterey, east to Tracy

**Recommendation — stop the PeMS-only rollout.** Selecting the roads by geography instead of starting with detectors yields 59 numbered routes. Freeways and expressways alone fall well below the provisional 85% goal. No new hosting or user-facing changes.

[Route and direction results](area.csv) · [Earlier ten-corridor study](REGIONAL.md)

| Mainline group | Directional miles | Mean covered miles | Mean coverage | Every mapped detector working |
|---|---:|---:|---:|---:|
| Interstate and other freeway or expressway sections | 1,499.0 | 931.0 | 62.1% | 78.9% |
| Remaining sections including unclassified | 1,579.1 | 129.5 | 8.2% | 9.7% |
| All numbered mainlines | 3,078.1 | 1,060.5 | 34.5% | 43.4% |

One mile in each direction counts as two. All estimates use unrounded lengths. Of the 931.0 freeway miles, 868.2 were interpolated and 62.9 were one-sided extensions. Point measurements have no length. Freeway coverage ranged from 61.3% to 62.8% across 1,152 intervals. Weekday peak coverage averaged 61.8% (07–09 and 16–18 Pacific). Of 2,481 matched mainline stations, 1,449 qualified at least once. Twenty-four routes had no matched stations and 27 had no usable mileage. Only 29 routes had any class 1 or 2 segments.

## Boundary and interpretation

The study uses an approximate rectangle from 36.55 to 38.34 degrees north and 123.10 to 121.30 degrees west. This includes some inland stretches beyond the Bay shoreline, including parts of I-5 and SR-99. It stops at the boundaries, including small fragments such as SR-120. It excludes local streets, ramps, suffixed alignments and highways outside the rectangle. A route number can cover several disconnected sections. The route 238 row groups both state and interstate portions. The original 10-, 15- and 17-route estimates use different endpoints and cannot be averaged into this result.

1. Clip [Caltrans directional postmile geometry](https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/SHN_Postmiles_Tenth/FeatureServer/0) to the rectangle. Split alignments at odometer jumps above 0.12 miles or spatial jumps above 320 metres. Match each short segment midpoint to the nearest same-numbered [functional classification](https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/CRS_Functional_Classification/FeatureServer/0) line within 100 metres. Class 1 and 2 are counted together. Other and unmatched segments remain in the full denominator. Classification and alignment are approximate, particularly near junctions and concurrent routes.
2. Match [PeMS mainline sites](https://pems.dot.ca.gov/feeds/vds_config.xml) by route and direction within 75 metres. Read all 16 [daily archives](https://pems.dot.ca.gov/feeds/clhouse/) for districts 3, 4, 5 and 10 on December 17–20, 2026. Each had 288 five-minute timestamps. Count speeds of 0–120 mph with positive samples and at least half the lane points observed. Missing and fully imputed speeds do not qualify.
3. Connect qualifying sites at most three miles apart, allowing a quarter mile beyond uncovered ends. Clip estimates at alignment breaks and suppress the known December 20 westbound SR-4 closure as in the earlier study. Sum covered directional miles each interval, then average. The all-sites scenario removes the closure and assumes every mapped station qualifies. It is specific to this geometry and these rules.
4. Treat this as potential speed coverage. The archives cannot establish publication latency, complete closure history, real-time uptime, baseline quality or the accuracy of interpolated speeds. The CSV includes end extensions in estimated miles. A blank freeway percentage means there was no matched freeway mileage.

## Reproduce

Use Node 22.12+, Bash and curl. Public GIS and station metadata change over time. The manual run downloads inputs outside the checkout, prints the private directory and writes area.csv and area.json there. The JSON contains geometry and interval totals for analysis. Keep raw data outside Pages.

```bash
cd ~/projects/sailing-gps-map
node --test tools/traffic-survey/*.test.mjs
bash tools/traffic-survey/area.sh
```
