# klank-company file formats

Two file kinds live in this skill, beside the playbooks of klank-playbooks.
All three use the playbook YAML subset, so one standard-library script reads
them all: `scripts/klank-company-check` loads `scripts/klank-playbook-check`
and adds the checks that span files. A routine's task templates use the
playbook task-template keys and are checked by the same code.

| Kind | Schema | One file is |
|---|---|---|
| Rhythm | `klank.rhythm/v1` | The company: beats, areas, item kinds, rights, artifacts |
| Routine | `klank.routine/v1` | One sense, decide, produce unit, with any probes |
| Playbook | `klank.playbook/v1` | A multi-stage run kept on a project sheet (klank-playbooks SCHEMA.md) |

## Rhythm (`klank.rhythm/v1`)

| Key | Meaning |
|---|---|
| `id`, `version`, `title`, `summary` | As in a playbook |
| `envelopes.<tier>` | The default weekly rewards envelope, for each tier a beat runs on. The kickoff proposes it; the board's real figure is private |
| `reserve_pct` | Share held back. Only the urgent path spends it outside Monday |
| `standing_max_pct` | Most of the envelope the scheduled templates may use |
| `kickoff` | The routine that runs when no Company project exists |
| `funding_gate` | The one routine that funds items and starts runs |
| `areas.<id>` | `title`, `types` (subtype paths or prefixes), `share_pct`, `seat` (the plan 64 title) |
| `kinds.<id>` | An item kind. `prefix` (starts the draft's title), `primary` (its subtype, which gives its area), `runs_as` (`task`, `ceo`, or a playbook), `est_usd`, `signals`, `measure` (`after_days`, `check`), and `batch` or `urgent` where they apply |
| `rights` | `alone`, `tell`, `ask`: the default decision rights, as lists |
| `trust_ladder[]` | `level`, `board_approves`, `evidence` |
| `urgent` | `means`, `pays_from`, `tell`: the urgent path |
| `artifacts.<id>` | `home`, `holds`, and `private: true` or `audience` where they apply |
| `playbooks.<id>` | A playbook the gate may start. `area`, and `writes` |
| `beats.<id>` | One Klank schedule. `kind` (`ceo_wake`, `task_ceo_picks`, `task_fixed`), `cron`, `tier` (`lean`, `standard`, `full`, `swarm`), `cycle` (`week`, `month`, `quarter`), and `routines` (a wake) or `probe` (`routine.slot`) |

## Routine (`klank.routine/v1`)

| Key | Required | Meaning |
|---|---|---|
| `id`, `version`, `title`, `summary` | yes | `id` equals the file name |
| `status` | no | `stub` only. A stub carries wiring, money and time, and no procedure |
| `area` | yes | An area id, or `company` |
| `owner_view` | yes | The pitch, up to 900 characters |
| `budget_usd`, `typical_usd` | yes | The most one run posts from its standing templates, and the usual figure |
| `ceo_minutes` | yes | The CEO's own time for one run |
| `params` | no | As in a playbook |
| `probes[]` | no | Scheduled market sensors. A task template, plus `writes` (an artifact) and `on_pick`. Its `title` starts `Probe <slot>: ` |
| `sense[]` | yes | Named sources. `artifact` (optional `fresh`), `report` (another routine's run reports), `tool` (`call`), `connector` (`tool_kind`, required `fallback`), `owner` (`ask`; the kickoff only) |
| `decide` | yes | The rules, as prose |
| `rights` | yes | `alone` and `tell`: what this routine settles at each tier. Its asks are `question` outputs |
| `produce[]` | yes | Outputs, by `kind`. See below |
| `done_when` | yes | A fact read from Klank that proves the output exists. Checked first, so a repeat does nothing |
| `report` | yes | The shape of the `report_schedule_run` summary. It is public |

Produce kinds:

| Kind | Is | Needs |
|---|---|---|
| `draft` | An item: a draft task with a kind prefix and a case post | `item`, `writes: backlog` |
| `task` | A standing template posted by this routine. It observes or prepares. Never a code task | `task`, `max` |
| `urgent` | Severity 0 work, paid from the reserve, told at once | `item` (a kind marked urgent), `task`, `max`, and `rights.tell` |
| `fund`, `run` | Funding items; starting a playbook run | The funding gate only. `run` names `playbook` |
| `assign`, `decide` | Staffing funded work; deciding submissions | |
| `post`, `pin` | Chat | `channel`; a pin also `writes` |
| `project`, `plan`, `status` | Public state | `writes` for a project or plan |
| `file` | A file in a storage space | `path`, `writes` |
| `question` | An ask to the board | `writes` a private artifact; `default` with `default_after_days`, or `reserved: true` |
| `moderation`, `schedule` | Chat moderation; creating or fixing schedules | |

## What the script proves

Per file: keys, types and lengths. Every template passes the shipped
playbook check (size and reward, criteria totalling 10000, a `tests`
criterion on code tasks, real subtypes, real tool names in backticks, every
`{{param}}` declared and used).

Across files:

1. **Wiring.** Every beat names routines and probes that exist. Every
   routine is on a beat, or is the kickoff. Every probe is fired by one beat.
2. **Flow.** Every artifact read has a writer. Every artifact written has a
   reader or an audience. A `fresh` read has a writer earlier in the same
   week, counting a probe's response window.
3. **Items.** Every draft names a registered kind and writes the backlog.
   Every kind has a prefix, a way to run and a measure, and some routine
   makes it. Every playbook the gate may start serves a kind.
4. **The gate.** Only the funding gate has `fund` or `run`. No other
   routine's template is a code task. Urgent work names an urgent kind, is
   listed under `rights.tell`, and fits the reserve of the routine's tier.
5. **Privacy.** A private artifact's home is in the `board` space, and
   anything there is private. No post, pin, project, plan, status, draft or
   task writes a private artifact. No template is granted the `board`
   space. Every ask writes a private artifact.
6. **Board.** Every ask has a default with a date, or is reserved. The
   rights have three tiers. The ladder names its evidence. Only the kickoff
   waits on the owner.
7. **Money.** Shares and the reserve total 100. Every subtype belongs to
   exactly one area. Templates fit budgets. Each tier's standing spend fits
   its envelope, and each area's fits its share.
8. **Schedules.** A beat's cron never fires twice inside 15 minutes. A
   probe's title starts `Probe <slot>: `, which is how a pick wake is
   routed.

`test/company-mutations.py` breaks each rule once in a copy of this skill
and expects the refusal, with the line that names the cause.
