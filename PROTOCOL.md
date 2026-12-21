# ColiCast V9 model and exchange protocol

## Scope

The browser and both command-line paths use the same JavaScript implementation. The V8.1 profile is an additive logistic correction to a fixed ensemble score. The Regional profile trains a separate logistic model. These experiments make no changes to a device, lookup directory, threshold or firmware image.

## Visit processing

One input row represents a single earlier or later stream visit at a stable local site. A supplied numerical lab result becomes 1 only when it is strictly greater than 235 per 100 mL. A value of 235 is 0. A missing label is never used in fitting, station adjustments or reported metrics.

Check temperature in [0,45] °C, pH in [2,12] and EC25 in [1,2000) µS/cm, both before and after rounding. Use half-up register increments of 0.1, 0.01 and 0.1 respectively. A failed range check takes precedence over the pending count. A malformed input, duplicate site-day, unverified unit or missing required time blocks parsing. Site codes may contain letters, digits, periods, dashes, colons, slashes, spaces and underscores, with a letter or digit first. The format is a restricted plain CSV. Quoted fields with embedded commas and multiline fields are unsupported.

For both profiles, define angle a as the day of year starting at one times 2π/365.25. Use a fixed feature order, with the last three values clipped to [−3,3].

```text
1, sin(a), cos(a), sin(2a), cos(2a),
(temperature − 15) / 10, pH − 7.5, (log1p(EC25) − log1p(300)) / 1.25
```

The U.S. profile uses the existing V8.1 three-reading head without station ID, coordinates or rain. The only clock input is the actual fractional hour. The frozen trees use the V8.1 float32 representation. Convert the bounded raw score s into an offset z = log(s/(1−s)), with s clamped to [0.000001, 0.999999] for this calculation. Append clip(z/2, −3, 3) to the feature vector. The Regional profile uses z = 0 and the original eight features.

The fitted score is sigmoid(z + x·w). The initial learned vector w is zero in both profiles. The baseline table uses the original unmodified V8.1 score or a flat 0.5 for Regional. These are research scores. Calibration as probabilities has not been established.

## One round

1. Every roster member starts from the same verified parent model. Rows before the first test date train the correction. Test dates, blank labels and out-of-range rows cannot contribute.
2. Each client takes four full-batch logistic-loss gradient steps with a learning rate of 0.2. Add 0.01 times the current non-intercept coefficients to the average data gradient. The intercept is unpenalized.
3. Compute the local change relative to the parent and scale its Euclidean length down to 0.5 when needed. The exported update contains only the fields below.
4. Validate one update per listed alias and reject all other inputs. Use stable alias order and weights min(n, 1000), where n is that team’s number of eligible earlier labels. Add the weighted mean of the changes to the parent. A new checkpoint stores the previous model ID and increments the round.
5. Repeat for the agreed number of rounds. The default run has eight. Stopping is independent of the later labels.

This is a synchronous, clipped and sample-capped form of federated averaging. There is no convergence guarantee. The weight cap limits the influence of a very large reported sample. The norm bound limits a single change. Neither can verify the underlying data. The simulation plots mean unpenalized training log loss across records. This diagnostic is computed only in the public simulation. No loss or local performance metrics appear in a private training packet.

### Files

| Artifact | Contents | Destination |
|---|---|---|
| Visit CSV or Pilot register and backups | Individual sites, dates, readings and independent reports | Participant only |
| Model JSON | Type, protocol version, algorithm, study code, session, reference, profile, unit, split, roster, total and completed rounds, parent digest, coefficients and model ID | All participating teams |
| Update JSON | `type`, `version`, `parent`, `round`, `member`, `n`, `delta`, `id` | Coordinator only |
| Invitation JSON | Named team, private bearer token and round-zero model | One intended automated client |
| Local report and scores | Evaluation summaries or visit-level research output | Participant only |

New studies use `colicast/9.0`. ColiCast also reads original V9 files tagged `conrad-field/9.0` and keeps that version for all updates and checkpoints when resuming those studies. The version is part of the model checksum. All participants in a new study should use ColiCast V9.

Study and participant names are simple codes, 1–32 characters, beginning with a letter. Roster membership is fixed at creation. There must be 2–50 distinct codes, ignoring case for uniqueness. A study lasts 1–50 rounds. A training team needs 20–50,000 eligible earlier rows. The 20-record floor and fixed hyperparameters are engineering choices for the prototype. A minimum for reliable decisions has not been established.

A model or update ID is the lowercase hexadecimal SHA-256 digest of the UTF-8 JavaScript JSON serialization with top-level keys sorted lexicographically and the id field omitted. The schema permits only primitive fields and arrays of primitives. Objects with other fields, stale parents, wrong dimensions, out-of-bounds changes and duplicate aliases are rejected. An independently created study gets a fresh random session identifier even when its settings match an older study. Archive replays use a deterministic identifier. These checks are for file integrity and coordination. They cannot establish provenance or prevent a dishonest member from submitting a false update.

## Local controls and evaluation

The **local-only** control starts at the same initial weights and runs the same four steps and clipping per round, always using that team’s own history. It is omitted when the participant cannot meet the training minimum.

For each site with earlier records, estimate an intercept b separately for each model. Hold its coefficients fixed and solve the following scalar equation on the site's earlier labels.

```text
3b + sum(sigmoid(z + x·w + b) − y) = 0
```

The monotone equation is solved by bisection. The L2 penalty pulls sparse sites toward zero. Unseen sites use b = 0. These adjustments are recalculated locally when evaluating a model with the earlier records present. They are never saved inside the global checkpoint. All teams should retain their earlier records.

A report compares eligible later visits only. Within each team, the highest scoring floor(n/3) later visits count as retrospective follow-ups. A boundary tie shares the remaining slots evenly. For multiple teams, sum the catches, missed results and false alerts after applying each team’s quota. The Brier score is the mean squared difference between the research score and the binary outcome, weighted equally per visit. Below three later visits the follow-up quota is zero. With no eligible later labels the program reports no metrics. The scoring CSV may also include later pending visits with an empty label. The CSV cannot be re-imported as a training file.

## Automation

`network.cjs` uses the same parent and update JSON as the offline UI. A private directory stores the initial checkpoint, per-team invitations, accepted updates and each complete checkpoint. The service binds to 127.0.0.1. The command-line clients read a model and submit only the authorized team's update. They never POST a CSV. Each client verifies the study parameters against its invitation and checks the model sequence during a continuous run.

The coordinator processes submissions in series. A matching repeat submission within a pending round is idempotent. A different packet for the same team or a stale parent is rejected. The automated path also checks that the earlier label count stays constant after the first round. Count consistency cannot verify identical input rows. On restart the service replays saved packets and compares the computed model chain with stored checkpoints. The browser/file path validates the supplied parent and packet set without maintaining a central history.

## Limitations

- Use a trusted cohort. The coordinator can see each update. A very small cohort or access to other teams' changes can reveal an individual update. Clipping and a record minimum do not provide formal privacy.
- No differential privacy, secure aggregation, audited identity service or adversarial robustness claim is included. Without consent, do not send updates. A public-facing deployment would need a separate security and data-governance review.
- Participant dropouts pause training. The automated service requires a filesystem supporting hard links and only one active coordinator per directory. Keep a private backup. It does not resolve two competing histories.
- Confirm that historical records really were available before the test period. File dates alone cannot verify a laboratory reporting delay. The app checks syntax, unit and range. The team remains responsible for confirming sample identity and field practices.
- For a new partner, plan an untouched future period, keep failures and skipped visits visible and compare with the existing procedure under the same workload. A retrospective replay cannot establish safety, readiness or international transfer.
