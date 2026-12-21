# Can nearby detectors identify slow traffic?

**Keep testing an orange and red overlay.** The [mileage study](AREA.md) measured how much road could be colored continuously. Here the question is whether a colored stretch agrees with an independent detector reading inside it. A blank road may have normal speeds or insufficient data. It gives no assurance that a road is open.

## Regional results

Across 1,131,014 withheld freeway and expressway readings, 41,226 were below 60% of local free-flow speed. Precision is the share of alerts confirmed by the withheld reading. Recall is the share of slow readings detected, counting unsupported slow readings as misses. F1 is their harmonic mean.

| Method | Hits | False alarms | Precision | Recall | F1 |
|---|---:|---:|---:|---:|---:|
| Linear, quarter-mile ends | 27,033 | 6,756 | 80.01% | 65.57% | 72.07% |
| Nearest, one-mile limit | 28,566 | 10,056 | 73.96% | 69.29% | 71.55% |
| Linear, one-mile ends | 28,728 | 7,751 | 78.75% | 69.68% | 73.94% |

Linear interpolation with one-mile ends had the highest freeway F1 among the [tested variants](congestion.csv). It added 1,695 hits and 995 false alarms over quarter-mile ends. Of 20,580 readings below 40%, it detected 16,181 as slow and classified 10,431 as red or darker. Treat severity as approximate.

**SR-4 needs separate attention.** Across both directions in the study boundary, linear with one-mile ends caught just 300 of 1,004 slow readings with 375 false alarms. Nearest with a one-mile limit caught 312 with 290 false alarms. Neither supports confident long extensions here. Next compare short marks around isolated slow detectors with stretches supported by two nearby slow readings. Review by direction and validate on different dates before choosing a default.

## Historical example

![SR-4 westbound and eastbound congestion at 8 AM and 5 PM Pacific on December 17, 2026](congestion.svg)

This distance chart illustrates the one-mile nearest rule using all eligible readings along the first 31 state highway odometer miles. Orange means 40% to below 60% of free flow, red 20% to below 40%, dark red below 20%. The gray line represents the underlying road. The app preview is unchanged.

## Method and limits

- Reuse the December 17–20, 2026 [regional inputs and geometry](AREA.md). Each five-minute period uses same-direction stations on one continuous alignment. Exclude the known December 20 SR-4 westbound closure and prevent estimates across it. Other closures may be unknown.
- For each station estimate free flow from the other three days using the 85th percentile of at least 144 qualifying speeds. Require a positive baseline. This retrospective test can use later days. A live baseline would need earlier history.
- Use qualifying readings with at least 50% observation as predictors. Test only fully observed readings. Remove the target and all readings within 0.001 mile of it before predicting. For linear methods interpolate speed and baseline separately between neighbors at most three miles apart. Otherwise extend the nearest reading only to the end limit. For nearest methods stop at the midpoint or radius, whichever comes first. Normal readings constrain the extent even though they are transparent.
- Across all road classes, 1,310,071 readings qualified at 1,185 sites on 31 of 59 numbered routes. Repeated station intervals count individually. They do not represent distinct incidents or equal shares of mileage. Dense roads carry more weight. There is no accuracy estimate for roads without reference readings. The same four days informed method selection. Live reliability remains untested.

## Reproduce

From the repository root with Node 22.12+, use the directory printed by the [regional collection script](AREA.md#reproduce). Reuse existing inputs when available. The command rewrites the regional outputs and writes congestion.csv and congestion.svg in that directory. Keep raw archives outside the checkout.

```bash
node --test tools/traffic-survey/*.test.mjs
node tools/traffic-survey/area.mjs "${dir:?Set dir to the regional input directory}" --congestion
```
