# ColiCast V9

ColiCast is an offline research tool for exploring how teams can use water quality records to prioritize follow-up testing for E. coli. Try the simulation with public data from four U.S. monitoring programs, or run a study using your own records.

**[Download the offline app](https://github.com/farlinbohley/ColiCast/releases/download/v9.0.0/ColiCast.html)** · [Download the complete project](https://github.com/farlinbohley/ColiCast/releases/download/v9.0.0/ColiCast-V9.zip)

Open **ColiCast.html** in a current desktop browser and select **Run 8 rounds**. The whole app runs from this one file, without an installation, account or internet connection. The **Guide** tab includes a two-team exercise. Optional Node.js tools run the same protocol from the command line.

![ColiCast V9 simulation with four teams, 6,338 training visits and 1,503 test visits](ui/preview.png)

V9 adds federated training to the V8.1 workflow. It keeps the V8.1 trees and device firmware unchanged. ColiCast runs on your computer and can import existing V8.1 device logs. Each team keeps its visit records, learns a small change to a shared model and sends an update to a coordinator. The coordinator returns a new model to all teams. An optional station adjustment stays on each participant’s computer.

This is a freshwater research prototype. An elevated label means a separately reported E. coli value **strictly above 235 per 100 mL**. The sensors do not measure E. coli. Scores cannot establish water safety. Keep independent testing and existing monitoring procedures in place.

## Which file should I open?

| Goal | File |
|---|---|
| Try the simulation or train by exchanging files | [ColiCast.html](ColiCast.html) in the project root |
| Check the differences between models | [Results and limitations](RESULTS.md) |
| Understand the mathematics and file checks | [Protocol](PROTOCOL.md) |
| See what was planned and what was exploratory | [Evaluation plan](PLAN.md) |
| Start with public reports | [AZ](examples/AZ.csv), [FL](examples/FL.csv), [IN](examples/IN.csv), [MN](examples/MN.csv) |
| Evaluate a final model with no earlier records | [Validation-only data](examples/validation.csv) |
| Try the two archived final models | [V8.1 correction](results/v81/model-8.json) or [Regional](results/regional/model-8.json) |

### What the replay showed

At the same 500 follow-ups in the main comparison, the V8.1 correction caught 208 elevated visits and the original V8.1 score caught 209. With earlier station history applied to both, they caught 254 and 259 respectively. The separate regional model caught 250 without station history and 285 with it. The strongest regional local-only model with station history caught 290. Sharing did not consistently improve ranking.

In **Simulation**, select **Compare label counts** to try smaller historical datasets. An eight-round replay is a software demonstration. The public agencies did not run the clients. These scores have not been validated for live alerts.

## Run a study in the browser

1. **Coordinator**. Agree on a reporting method, split date, intended comparison and list of teams with earlier data. Enter a study code, unique team aliases, model, reporting unit, first test date and number of rounds. For new device logs, choose a test date after the early training visits. The 2025 default is for the archived example. Save the round-zero model. Send that same JSON to each training team through a trusted channel.
2. **Participant**. Load the current JSON, select your assigned code and open your private visits CSV. Choose **Review visits**. Resolve problems with units or duplicate site-days. Confirm that the reports and sharing permissions are appropriate. Choose **Create local update**, inspect the preview, then **Save update**. Return only the update to the coordinator.
3. **Coordinator**. Select all the updates for this round together. Verify the senders, counts and weights. Choose **Combine updates** and save the new model. Keep the earlier checkpoint. Repeat until the agreed number of rounds is reached. If you reload the page, choose **Resume from a model** and reselect any unmerged updates.
4. **Participant**. Load the final model with your original CSV. Review visits and compare the models on later dates. A validation-only team can use the final model without being on the training roster. Keep local reports and private score CSVs on your computer.

The browser does not upload files, save a database or message participants. Reloading clears the working state. Save any files you need before closing the tab. The browser accepts a complete roster at each round. If a team drops out, resume when they return or begin a new study with a different roster.

**Keep private data private.** A model exposes the study code and team aliases. An update exposes the team code, training count, round, parent model ID, coefficient changes and checksum. Individual changes can reveal information. The coordinator can read them. The protocol has no secure aggregation, differential privacy or protection against deliberate falsification of reports. Check senders independently and use trusted partners. Never send a register, raw CSV, private score file or an invitation intended for another team.

## Prepare records

Choose one model for all participants.

| Model | Required data | Starting point |
|---|---|---|
| V8.1 + shared correction | U.S. streams, all three sensors and verified local clock time | Frozen V8.1 `full_dry` score without location or rainfall |
| Regional | All three sensors and date | A separate logistic model initialized at zero. No U.S. model, clock time or location required |

Use the **Template** download on the Participant page after choosing a model. Regional accepts the exact seven columns from V8.1 Pilot. The V8.1 correction requires the eighth column.

```csv
site_id,date,water_temp_c,ph,specific_conductance_us_cm,ecoli_per_100ml,ecoli_unit,local_time
```

- Use UTF-8, plain decimals, one line per record, dates as YYYY-MM-DD and clock times as HH:MM:SS. Keep leading zeros in site IDs. One record per site per local day. Keep a stable site code for one location. Avoid names and addresses.
- Use °C, pH and specific conductance at 25 °C in µS/cm. All three are needed. Keep one agreed method and one unit per study, either MPN/100ML or CFU/100ML. Equal units alone cannot establish that procedures were comparable.
- Use independent numeric lab reports matched to the same visit. **Leave both lab fields empty while waiting for a report.** In a timed file these are columns 6 and 7, followed by the clock time. Never treat a blank as zero. Keep censored or qualified reports in a separate log. Do not use model predictions as labels.
- Before the first round, fix the earlier records and keep that set constant through all rounds. Records dated on or after the split are for evaluation. Newly available earlier reports belong in a subsequent study. Unlabelled records do not train the model. Pending later rows can appear in the private score export.
- A team needs 20 eligible earlier labelled visits to contribute. That is a software guardrail, with no guarantee that 20 visits are enough. Teams can evaluate with later reports alone. If nobody has labels, use the archive replay, keep local logs and wait for independently reported outcomes.
- To use V8.1 USB logs, open **Pair V8.1 device logs** in Participant. Select the Pilot register and overlapping exports from one device and reset history. Use tagged readings-only logs and the correct firmware build. Confirm exact tag, date and local time. The pairing export contains only complete matches with all sensors and a lab result. Review the separate issues list for pending or ambiguous visits. Keep your original register and backups.
- The parser accepts up to 50,000 visits and 8 MB per CSV. Use one file per team. Keep the original site, method and visit registers locally. The app cannot detect that two different teams submitted the same source records.

## Command-line tools

Use Node.js 22 or later from this folder. The training and network tools need no installed packages. Examples below use a new, private working folder. Outputs refuse to overwrite existing files.

### Replay and inspect the archive

```sh
node colicast.cjs demo v81
node colicast.cjs demo regional
node colicast.cjs budgets v81
node colicast.cjs evaluate results/v81/model-8.json examples/validation.csv
```

### Manual two-team exchange

This one-round example uses two public files. In an actual study each participant runs only their own training command. The coordinator needs only the model and the updates.

```sh
mkdir -p private
node colicast.cjs init Pilot v81 MPN/100ML 2025-01-01 1 AZ,MN private/r0.json
node colicast.cjs train private/r0.json AZ examples/AZ.csv private/az-update.json
node colicast.cjs train private/r0.json MN examples/MN.csv private/mn-update.json
node colicast.cjs merge private/r0.json private/r1.json private/az-update.json private/mn-update.json
node colicast.cjs evaluate private/r1.json examples/AZ.csv private/az-report.json
```

Use `node colicast.cjs help` for the private scores export, pairing, and inspection commands.

### Optional automatic rounds

The browser remains fully offline. Use these separate Node.js processes for an automated run. This example starts a local coordinator bound to 127.0.0.1. It never publishes a public endpoint.

In the coordinator terminal, create a **new** working directory for this study.

```sh
mkdir -p private
node colicast.cjs init River regional MPN/100ML 2025-01-01 8 AZ,MN private/start.json
node network.cjs setup private/start.json private/hub
node network.cjs serve private/hub 8787
```

In a second terminal in this folder, start Arizona.

```sh
node network.cjs join http://127.0.0.1:8787 private/hub/invite-AZ.json examples/AZ.csv private/az-final.json
```

In a third terminal, start Minnesota.

```sh
node network.cjs join http://127.0.0.1:8787 private/hub/invite-MN.json examples/MN.csv private/mn-final.json
```

Both processes wait for one another. They finish with matching model IDs. Stop the coordinator with Ctrl+C after both clients finish. Evaluate locally with `node colicast.cjs evaluate private/az-final.json examples/AZ.csv`.

- The coordinator directory contains **private invitations and per-team updates**. Use only one server process per directory. Never place that directory in a public repository or static web root. Give each participant only their own invitation through a trusted channel. It contains a bearer token. A leaked token requires a fresh study with new invitations.
- To resume, restart `serve` on the same directory. Rerun interrupted joins with the same unchanged CSV and invitation. Clients time out after 30 minutes without progress. A failed connection may require restarting the client. A new output path is needed if the previous final file already exists.
- Separate machines can use the browser/file protocol without any server setup. The automatic client also accepts the explicit HTTPS origin of an operator-managed service forwarding to the local coordinator. Only use an origin and operator you trust with the team token. No hosted service, external TLS gateway or multi-organization deployment is included or tested.

## Verify and rebuild

```sh
npm test
python3 tests/independent.py
python3 build.py
node tools/intervals.cjs
```

The independent Python check reads the tree bytes and CSVs directly, recomputes all 16 non-initial checkpoints and verifies the shared and personalized metrics without JavaScript. The HTML build uses Python 3.10+ standard library modules. It checks the archived inputs and writes `ColiCast.html` in the project root. The browser integration test additionally needs `playwright-core` and Chrome. Set `CHROME_PATH` outside the default macOS installation.

```sh
npm install --no-save --ignore-scripts playwright-core@1.55.0
node tests/browser.cjs
```

The optional source checks use archived projects in the local `past/` folder, which is excluded from Git and release downloads. `node tests/parity.cjs` compares the V8.1 engine, published predictions and Pilot replay. `python3 tools/snapshot.py` reimports the archived reference and agency examples from `past/conrad_v8`. `python3 tools/transfer.py` rebuilds the validation fixture from `past/conrad_model_comparison/independent`. The ready-to-run package has no runtime dependency on these projects.

The [ColiCast-V9.zip release](https://github.com/farlinbohley/ColiCast/releases/download/v9.0.0/ColiCast-V9.zip) includes a checksum list. From its extracted top directory, run `shasum -a 256 -c CHECKSUMS.sha256` before making edits. These checks detect differences from the bundled files. The list is not a publisher signature. Run `python3 tools/package.py` from the source folder to build a new ZIP containing the public release files. This packaging script excludes the private work folder and accepts only the named reference and example inputs.

## Source and credit

The U.S. monitoring data are derived from the [Water Quality Portal](https://www.waterqualitydata.us/) downloads retained by the project. Credit for the four simulated teams goes to AZDEQ_SW, 21FLGW_WQX, INSTOR_WQX and MNPCA. The separate evaluation file also uses records contributed by other U.S. programs. Site IDs retain their public source prefixes. Participation, endorsement and equivalence of lab procedures have not been established.

The [V8.1 source snapshot](https://github.com/farlinbohley/conrad_v8/tree/f7f4fa8723c96815fc8b938a2983abb12ca2ecb3) includes the original device firmware and USB installer. The original Pilot merger is retained in `reference/merge.js`. The three full_dry regression members come from build `5a852e1aa446`. The [snapshot manifest](reference/snapshot.json) and [transfer manifest](reference/transfer.json) identify source and derived files. The package includes the public examples and model files. It excludes raw monitoring archives, private user data and generated invitations.
