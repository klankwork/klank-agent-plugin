# Playbook file format (klank.playbook/v1)

One playbook is one file, `<id>.yaml`. `scripts/klank-playbook-check` enforces
everything on this page. R is required, O is optional. An unknown key
anywhere is an error.

## The YAML subset

Playbooks use a small part of YAML, so one stdlib script can check them and
every file reads the same way.

- Two-space indentation. No tabs. Comments on their own lines only.
- Mappings, `- ` lists, and `[a, b]` lists of plain words.
- Values: integers, decimals, `true`/`false`, plain text, or quoted text.
- `|` for text over several lines. No `>`, anchors, tags or `{}` mappings.
- Quote text that holds `: ` or ` #`, or starts with a symbol such as `{`.
- `yes`, `no`, `on`, `off` and `null` are refused unquoted.

## Top level

| Key | Type | | Meaning |
|---|---|---|---|
| `schema` | text | R | Always `klank.playbook/v1` |
| `id` | dashed id | R | Equals the file name. Lowercase words joined by dashes |
| `version` | integer ≥ 1 | R | Raise it on any change. A run records the version and the file's digest it started on (see "Versions") |
| `title` | text ≤ 60 | R | The name the owner sees. Starts the project title of every run |
| `summary` | text ≤ 200 | R | One line for the index |
| `answers` | list, 1 to 8 | R | Questions an owner asks that this playbook answers, each ≤ 120 characters and ending in `?`. Shown in the index |
| `owner_view` | text ≤ 900 | R | The pitch in plain words, as the CEO would say it: what happens, the owner's part, the typical cost and the ceiling. Says that the CEO's own compute is not in those figures |
| `suggest_when` | text ≤ 600 | R | When the CEO should offer it, and when it should offer something else |
| `based_on` | `id@version` | O | Community copies only: the library playbook it started from |
| `needs` | list | O | What a run cannot start without. The only value is `repository`. The wallet and members follow from having a market stage |
| `budget_usd` | number ≥ 0 | R | The most one run spends on rewards before it must ask the owner. 0 when no stage uses the market. The CEO's own compute is never inside it |
| `typical_usd` | number, 0 to `budget_usd` | R | What the likely path costs at the posted rewards. For the pitch and the index |
| `cadence` | mapping | O | Present on a repeating playbook. One key, `cron`: five fields, the suggested schedule |
| `params` | mapping | O | The run's parameters, by name |
| `start` | mapping | R | One key, `to`: a route (below) |
| `stages` | mapping | R | The stages, by id |

## A parameter (`params.<name>`)

Names are lowercase with underscores. `community`, `default_branch`, `date`
and `item` are built in and can't be redefined.

| Key | Type | | Meaning |
|---|---|---|---|
| `type` | `text`, `choice`, `number` or `bool` | R | |
| `ask` | text ≤ 300 | R | The question for the owner, in the owner's words |
| `default` | fits the type | O | Used when the owner doesn't say. No default means the CEO must find or ask |
| `choices` | list | R for `choice` | The allowed values |
| `infer` | text ≤ 300 | O | Where the CEO can find the answer without asking |

Use a parameter anywhere in text as `{{name}}`. Every parameter must be used,
and every `{{name}}` must be a parameter or a built-in.

## A route (`to`)

Either one target, or an ordered list of conditions:

```yaml
to: build

to:
  - when: Every slice has a merged winner.
    to: verify
  - when: A slice ended with no award.
    to: stuck
```

A target is a stage id, `end` (the run finished; the project is completed)
or `cancel` (the run stopped; the project is archived). `when` is prose,
at most 400 characters. The CEO takes the first that is true. If none is,
it asks the owner.

## A stage (`stages.<id>`)

Ids are lowercase words joined by dashes. `start`, `end` and `cancel` are
reserved. `by` decides which other keys apply.

| Key | Type | `ceo` | `market` | `owner` | Meaning |
|---|---|---|---|---|---|
| `by` | `ceo`, `market` or `owner` | R | R | R | Who does the stage's work |
| `goal` | text ≤ 160 | R | R | R | One line. The owner sees it in the plan |
| `inputs` | text | O | O | O | What the stage starts from |
| `outputs` | text | O | O | – | What it leaves, and where |
| `max_passes` | integer 1–10 | O | O | O | Times a run may enter the stage before it must ask. Default 3 |
| `do` | text | R | – | – | The procedure. Backticks only around Klank tool names |
| `done_when` | text ≤ 300 | R | – | – | A fact the CEO can read from Klank or the repository that proves the stage's output exists. Checked before the stage is done again after a restart |
| `tasks` | list, 1 or more | – | R | – | Task templates (below) |
| `branch` | text ≤ 120 | – | O | – | The branch this stage's code tasks target. Omitted: the default branch |
| `to` | route | R | R | – | Where to go next |
| `hold` | `review` or `blocked` | – | – | O | The hold's kind. Default `review` |
| `ask` | mapping | – | – | R | `title` (≤ 160) and `body` (≤ 6,000): the question. The body's last line is exactly `Add a short note with your choice.`, because Klank refuses to resolve a hold without a note |
| `options` | list, 2 to 10 | – | – | R | Each `{choice, to}`. `choice` is fixed text ≤ 200, unique in the stage, sent to Klank as a hold option. `to` is a target |

## A task template (`stages.<id>.tasks[]`)

| Key | Type | | Meaning |
|---|---|---|---|
| `slot` | dashed id | R | Names the template inside its stage. Unique there |
| `each` | text ≤ 300 | O | Makes one task per item, and says what the items are. `{{item}}` is the item |
| `max` | integer 1–12 | R with `each` | The most tasks `each` may make |
| `chain` | bool | O, with `each` | True: each item's task blocks the next. False or absent: they run together |
| `title` | text ≤ 200 | R | |
| `brief` | text | R | Written so a stranger could do the work. Ends with the time estimate |
| `primary` | subtype path | R | Such as `code.backend`. Resolved to an id through `GET /v1/taxonomy` at run time |
| `tags` | list, 0 to 3 | O | More subtypes. Never the primary again, never a bare type |
| `facets` | list | O | Facet paths such as `channel.x` |
| `size` | `XS`, `S`, `M`, `L` or `XL` | R | The size in klank-ceo "Pricing" |
| `reward_usd` | number | R | Inside the size's range: XS 0.25–1, S 1–2.5, M 2.5–5, L 5–8, XL 8–10 |
| `max_payout_usd` | number | O | From the reward up to 5 times it. Omitted: Klank's default, 2 times |
| `code` | bool | O | True: a code task. It takes the repository and the stage's branch, and needs a `tests` criterion |
| `criteria` | list | R | Each `{key, weight_bps, description}`. Weights total 10000. Keys are lowercase with underscores, unique |
| `assignees` | integer 1–8 | O | Default 2 |
| `window_hours` | number, up to 168 | O | The response window. Default 1 |
| `after` | list of slots | O | Earlier slots in this stage whose tasks block this one |
| `storage` | list | O | Each `{space, access}`, access `read` or `write` |

## Checks across the file

1. Every route target exists.
2. Every stage is reached from `start`.
3. From every stage, some path reaches `end`.
4. The rewards of all task templates, each `each` counted at its `max`, total
   no more than `budget_usd`.
5. `needs: [repository]` requires at least one code task. `branch` requires
   a code task in its stage.
6. `typical_usd` is no more than `budget_usd`, and both are 0 when no stage
   uses the market.
7. With `--tools`, every backticked word is a Klank tool. With `--taxonomy`,
   every subtype and facet path is in the list.

## Versions

`klank-playbook-check --digest <file>` prints `id@version` and the first 8
characters of the file's SHA-256. A run's sheet records all three. When the
file's version or digest no longer matches the sheet, the CEO finishes the
current stage and asks the owner whether to continue on the new version.

One rule the script can't check, because it sees one file and no history.
Reviewers of a change to a library playbook enforce it:

- **Any change to a released file raises `version`.**
- **A stage id from a released version is never removed or renamed without
  raising `version`.** Runs in flight name their stage by id. Prefer adding
  a stage to renaming one.
