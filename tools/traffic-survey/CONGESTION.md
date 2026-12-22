# Simplified congestion map

![Historical regional map with separate directions and SR-4 close-ups](slowdowns.svg)

**Owner decision · simplified only.** Draw orange, red and dark red slowdowns. Limit isolated marks to a quarter mile per side. Join consecutive slow detectors on the same alignment and direction up to three miles apart. Split shades at the midpoint. Normal readings bound the marks and known closures take precedence. Blank roads can mean normal speeds or missing data.

The historical December 17, 2026, 8 AM Pacific map uses 1,395 qualifying readings. Of 195 slow readings, 174 connected and 21 stood alone. SR-4 shows eight connected westbound readings and one isolated eastbound reading. The sample cannot establish live reliability or fill uninstrumented corridors.

**Next** carry the simplified rule into the regional Street Map sample and verify direction, zoom and visibility on mobile. No further algorithm comparison. No SR-4-only release. Keep TrafficGo, Pages packaging, tunnel changes and live activation deferred.

The directions are separated so one carriageway cannot obscure the opposite direction. The underlying gray lines show numbered highways in the study boundary, including highways without eligible detectors. On SR-4 the westbound marks span about 5.37 miles in total and the eastbound mark spans 0.44 mile. Distances describe the drawn segments. Actual queue lengths are unknown.

Run `node tools/traffic-survey/area.mjs "$dir" --slowdowns` with the [regional inputs](AREA.md#reproduce) to write slowdowns.svg and print counts by alignment. This mode uses all eligible observations for the snapshot. It skips the historical model comparison. The first day is Thursday and its baseline uses the following three archive days. Live use would require preceding history.

## Earlier validation of short marks and paired segments

A single slow detector colors up to a quarter mile on each side, stopping at a nearer midpoint. Join consecutive slow readings within two or three miles on the same directional alignment. Split shades at the midpoint. A qualifying normal reading interrupts a pair. Missing readings do not supply evidence of normal speeds. The distance limit and known closure boundaries still apply.

Pairing trades fewer false alarms for more missed slowdowns in both periods. Withholding a detector removes the very mark that a functioning detector would place on the map. These results test how far to extend colors between measurements. They cannot tell us what percentage of actual traffic jams the map would show.

| Freeway rule | Dec 17–20 precision | Recall | Dec 10–13 precision | Recall |
|---|---:|---:|---:|---:|
| Quarter-mile marks alone | 83.85% | 29.74% | 83.80% | 30.64% |
| Pairs up to two miles | 85.90% | 48.65% | 85.91% | 50.64% |
| Pairs up to three miles | 85.78% | 51.36% | 85.94% | 54.05% |
| Linear, one-mile ends | 78.75% | 69.68% | 81.05% | 70.78% |

The [December 10–13 check](congestion-dec10-13.csv) used separate archives for the same weekdays, with baselines computed within that period. Across 1,183 sites on 31 routes, 1,313,323 readings qualified. Of 1,130,921 freeway readings, 44,226 were slow. Three-mile pairs yielded 23,906 hits and 3,912 false alarms versus 31,303 and 7,320 for linear with one-mile ends. No closure history was supplied for this earlier period.

| SR-4 | Slow readings | Three-mile pair hits | False alarms | Linear one-mile hits | False alarms |
|---|---:|---:|---:|---:|---:|
| Dec 10–13 west | 345 | 186 | 27 | 211 | 10 |
| Dec 10–13 east | 245 | 34 | 14 | 83 | 189 |
| Dec 17–20 west | 662 | 144 | 87 | 196 | 255 |
| Dec 17–20 east | 342 | 19 | 16 | 104 | 120 |

Eastbound performance is especially weak. In the later period, 305 of 342 slow eastbound samples had no estimate under the three-mile rule. A blank stretch is inconclusive.

## December 17–20 regional results

Across 1,131,014 withheld freeway and expressway readings, 41,226 were below 60% of local free-flow speed. Precision is the share of alerts confirmed by the withheld reading. Recall is the share of slow readings detected, counting unsupported slow readings as misses. F1 is their harmonic mean.

| Method | Hits | False alarms | Precision | Recall | F1 |
|---|---:|---:|---:|---:|---:|
| Linear, quarter-mile ends | 27,033 | 6,756 | 80.01% | 65.57% | 72.07% |
| Nearest, one-mile limit | 28,566 | 10,056 | 73.96% | 69.29% | 71.55% |
| Linear, one-mile ends | 28,728 | 7,751 | 78.75% | 69.68% | 73.94% |

Linear interpolation with one-mile ends had the highest freeway F1 among the [tested variants](congestion.csv). It added 1,695 hits and 995 false alarms over quarter-mile ends. Of 20,580 readings below 40%, it detected 16,181 as slow and classified 10,431 as red or darker. Treat severity as approximate.

**SR-4 needs separate attention.** Across both directions in the study boundary, linear with one-mile ends caught just 300 of 1,004 slow readings with 375 false alarms. Nearest with a one-mile limit caught 312 with 290 false alarms. Neither supports confident long extensions here. See the paired comparison above.

## Historical example

![SR-4 westbound and eastbound congestion at 8 AM and 5 PM Pacific on December 17, 2026](congestion.svg)

This distance chart illustrates the three-mile pair rule using all eligible readings along the first 31 state highway odometer miles. Orange means 40% to below 60% of free flow, red 20% to below 40%, dark red below 20%. The gray line represents the underlying road. The app preview is unchanged.

## Method and limits

- Reuse the December 17–20, 2026 [regional inputs and geometry](AREA.md). Each five-minute period uses same-direction stations on one continuous alignment. Exclude the known December 20 SR-4 westbound closure and prevent estimates across it. Other closures may be unknown.
- For each station estimate free flow from the other three days using the 85th percentile of at least 144 qualifying speeds. Require a positive baseline. This retrospective test can use later days. A live baseline would need earlier history.
- Use qualifying readings with at least 50% observation as predictors. Test only fully observed readings. Remove the target and all readings within 0.001 mile of it before predicting. For linear methods interpolate speed and baseline separately between neighbors at most three miles apart. Otherwise extend the nearest reading only to the end limit. For nearest methods stop at the midpoint or radius, whichever comes first. Normal readings constrain the extent even though they are transparent.
- Across all road classes, 1,310,071 readings qualified at 1,185 sites on 31 of 59 numbered routes. Repeated station intervals count individually. They do not represent distinct incidents or equal shares of mileage. Dense roads carry more weight. There is no accuracy estimate for roads without reference readings. The same four days informed method selection. Live reliability remains untested.

## Reproduce

From the repository root with Node 22.12+, use the directory printed by the [regional collection script](AREA.md#reproduce). Reuse existing inputs when available. Use separate input directories for each period. The command rewrites the regional outputs and writes congestion.csv and congestion.svg in that directory. Keep raw archives outside the checkout.

```bash
node --test tools/traffic-survey/*.test.mjs
node tools/traffic-survey/area.mjs "${dir:?Set dir to the regional input directory}" --congestion
```

For the independent check, reuse the station configuration and GIS files. From the same shell, download the other 16 archives into a separate temporary directory.

```bash
(
  set -eu
  check=$(mktemp -d)
  echo "$check"
  cp "$dir"/{vds_config.xml,[pc]*.json} "$check/"
  for d in 03 04 05 10; do
    for day in 10 11 12 13; do
      f=d${d}_text_station_5min_2026_12_${day}.txt.gz
      curl -fsSL --retry 2 --max-time 180 "https://pems.dot.ca.gov/feeds/clhouse/d$d/2026/12/text/station_5min/$f" -o "$check/$f"
    done
  done
  node tools/traffic-survey/area.mjs "$check" --congestion --previous-week
)
```

The previous-week run writes congestion.csv in the temporary directory. The committed copy is named congestion-dec10-13.csv.
