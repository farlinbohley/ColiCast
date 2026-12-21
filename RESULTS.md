# ColiCast V9 · archive replay

**Software result** — Four local clients can train one shared correction without transferring observation rows. The shared correction had mixed ranking results. The main archive gives no clear advantage over the frozen V8.1 score at equal follow-up capacity.

## Four simulated teams

The archived U.S. monitoring networks supplied 6,473 earlier records and 1,577 later records with MPN reports and all three sensors. The range check excluded 135 earlier and 74 later records, including 18 later elevated results. This left 6,338 earlier training records and 1,503 later evaluation visits, 566 of which were elevated. The cutoff for training was January 1, 2025. There were 934 later visits to stations with earlier history and 569 to stations without it.

Each team received one retrospective follow-up per three later eligible records, rounded down. The 500 follow-ups were split across teams. The comparisons below use the same later visits and quota. A higher caught count is better. The Brier column measures mean squared error, where lower is better.

| Approach | Caught | Missed | False alerts | Brier |
|---|---:|---:|---:|---:|
| Frozen V8.1 full_dry | 209 | 357 | 291 | 0.252 |
| Local correction only | 209 | 357 | 291 | 0.234 |
| Federated correction | 208 | 358 | 292 | 0.238 |
| Frozen V8.1 + site | 259 | 307 | 241 | 0.213 |
| Local correction + site | 258 | 308 | 242 | 0.211 |
| Federated correction + site | 254 | 312 | 246 | 0.208 |

**The choice of control matters.** Adding earlier station information to the federated correction increased catches by 46. Adding that same information to the frozen V8.1 score increased catches by 50. Attributing the entire change to federated learning would overstate its effect. The last two non-federated site controls were added after the original comparison.

| Team | Training | Test | Slots | Elevated | Frozen | Shared | Frozen + site | Shared + site |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Arizona | 101 | 233 | 77 | 33 | 13 | 13 | 12 | 12 |
| Florida | 2,869 | 487 | 162 | 127 | 41 | 43 | 72 | 73 |
| Indiana | 777 | 528 | 176 | 281 | 107 | 103 | 114 | 108 |
| Minnesota | 2,591 | 255 | 85 | 125 | 48 | 49 | 61 | 61 |

## Regional option

The separate Regional approach starts without the V8.1 score. It uses the date, temperature, pH and log conductivity. The same eight-round schedule and later visits were used. A flat score ties all visits. Its fractional catches represent the expected outcome of sharing the tied quota.

| Approach | Caught | Missed | False alerts | Brier |
|---|---:|---:|---:|---:|
| Flat score | 188.5 | 377.5 | 311.5 | 0.250 |
| Regional local only | 230 | 336 | 270 | 0.215 |
| Regional federated | 250 | 316 | 250 | 0.231 |
| Flat score + site | 264.7 | 301.3 | 235.3 | 0.205 |
| Regional local + site | 290 | 276 | 210 | 0.191 |
| Regional federated + site | 285 | 281 | 215 | 0.196 |

The shared Regional model reached 20 more elevated visits than a regional local-only fit. With station history on both sides, it reached five fewer. All these observations came from U.S. archives.

## How uncertain are these differences?

Paired exploratory 95% percentile intervals resampled 87 whole watersheds within the four agencies 5,000 times. For each draw, recompute the quota within each team and compare the two methods on the same visits. Positive differences favor sharing. The fits remain fixed. These intervals omit retraining uncertainty, partner selection and other sources of distribution change.

| Shared approach minus control | Difference per 100 follow-ups | 95% interval |
|---|---:|---:|
| V8.1 correction minus frozen V8.1 | −0.2 | −2.8 to +3.0 |
| V8.1 correction minus local correction | −0.2 | −2.6 to +1.6 |
| V8.1 correction + site minus frozen V8.1 + site | −1.0 | −2.6 to +1.6 |
| Regional minus local Regional | +4.0 | −1.3 to +9.9 |
| Regional + site minus local Regional + site | −1.0 | −6.4 to +4.9 |

Each interval in this table includes zero. See [all paired estimates](results/intervals.json).

## When historical reports are scarce

These exploratory runs retained only each team's most recent eligible earlier records up to the displayed limit. They used the same 500 later follow-ups, with no coefficient or site adjustment learned from the omitted records. Each cell shows elevated visits caught.

| Earlier reports per team | Training total | Local correction | Shared correction | Shared correction + site | Local Regional | Shared Regional | Shared Regional + site |
|---|---:|---:|---:|---:|---:|---:|---:|
| 20 | 80 | 215 | 212 | 218 | 211 | 212 | 228 |
| 50 | 200 | 211 | 204 | 221 | 206 | 205 | 245 |
| 100 | 400 | 212 | 210 | 232 | 227 | 236 | 273 |
| All available | 6,338 | 209 | 208 | 254 | 230 | 250 | 285 |

The mix of dates and sites changes with the limit. The results cannot determine a universal sample requirement. Twenty earlier labels is a software minimum only. See the full [V8.1](results/v81/budgets.json) and [Regional](results/regional/budgets.json) comparisons.

## A participant with no local training data

An exploratory transfer check used the existing independent-station comparison. All 214 eligible station IDs were absent from the four training examples and the V8.1 core training file. The stations were drawn from watersheds already familiar to the project. Earlier analyses examined the same records. No additional training was performed.

Of 2,034 matched station-days in the source, 1,318 had the MPN unit used in this study. The range check excluded 35, including 18 elevated reports. The remaining 1,283 visits came from 32 monitoring programs in eight states and 63 watersheds. Only 52 had a common activity ID. The rest depended on matching timestamps. Matching units and times alone cannot verify identical methods or sample identity.

At a single quota of 427 follow-ups, 554 eligible results were elevated. The frozen V8.1 full_dry score caught 205, its shared correction caught 217 and the shared Regional model caught 218. The shared correction missed 337 elevated reports. This group is separate from the main comparison and cannot establish general performance at new sites. Use [the validation CSV](examples/validation.csv) with either final model in Participant to replay it.

## Reproduction

The [protocol](PROTOCOL.md) defines the estimators and inputs. The [original plan and exploratory additions](PLAN.md) distinguish the analyses. The [V8.1 report](results/v81/report.json) and [Regional report](results/regional/report.json) contain per-team counts, training loss and all control metrics. Run `node colicast.cjs demo v81` or `node colicast.cjs demo regional` to repeat the main comparisons. The separate checks are described in the [project guide](README.md).

This is an offline software study using archived public data. There was no physical deployment, live partner trial or independent prospective validation. Station effects require earlier results from the actual station. No comparison establishes a threshold for water use.
