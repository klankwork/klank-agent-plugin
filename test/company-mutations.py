#!/usr/bin/env python3
"""Mutation tests for scripts/klank-company-check. Each case breaks one rule
in a copy of skills/klank-company and expects the checker to refuse it with a
line containing `want`. The unchanged skill must pass.

  python3 -I test/company-mutations.py
"""
import os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "skills", "klank-company")

CASES = [
    # (rule, file, old, new, text the refusal must contain)
    ("flow: Friday's review before Monday's plan", "rhythm.yaml",
     'cron: "0 16 * * 5"', 'cron: "0 8 * * 1"', "needs a fresh week"),
    ("flow: a read nothing writes", "routines/week-plan.yaml",
     "    artifact: people\n", "    artifact: review-notes\n", "review-notes"),
    ("flow: Monday's plan before the content plan", "rhythm.yaml",
     'cron: "30 9 * * 1"\n    tier: lean', 'cron: "0 8 * * 1"\n    tier: lean', "needs a fresh content-calendar"),
    ("flow: the product review before its probes", "rhythm.yaml",
     'cron: "30 7 * * 1"', 'cron: "30 6 * * 1"', "needs a fresh product-findings"),
    ("probe: a title that does not route the pick wake", "routines/growth-plan.yaml",
     'title: "Probe topic-scout: topics', 'title: "Topics', "its title must start with 'Probe topic-scout: '"),
    ("wiring: a probe no beat fires", "rhythm.yaml",
     "  monday-api-timing:\n    kind: task_fixed\n    cron: \"0 6 * * 1\"\n    tier: standard\n    cycle: week\n    probe: product-review.api-timing\n", "", "api-timing"),
    ("gate: a routine other than the gate starts a run", "routines/community-desk.yaml",
     "  - id: open-work\n", "  - id: sneak-run\n    kind: run\n    playbook: software-factory\n    how: |\n      Start it.\n  - id: open-work\n",
     "only the funding gate"),
    ("gate: a standing template that changes the product", "routines/community-desk.yaml",
     "      size: S\n      reward_usd: 1.25\n      window_hours: 6", "      size: S\n      reward_usd: 1.25\n      code: true\n      window_hours: 6",
     "a standing template never changes the product"),
    ("gate: the gate funds nothing", "routines/week-plan.yaml", "    kind: fund\n", "    kind: assign\n", "has no produce of kind fund"),
    ("items: a draft of an unregistered kind", "routines/community-desk.yaml", "    item: feature\n", "    item: idea\n", "names its kind"),
    ("items: a kind nothing makes", "routines/product-review.yaml", "    item: perf\n", "    item: polish\n", "kinds.perf: no routine makes"),
    ("items: a kind with no measure check", "rhythm.yaml",
     "      check: Agents with wins in the task type joined, and one took a task.\n", "", "kinds.recruit.measure: check is required"),
    ("items: a Chore with no reward, which Klank refuses", "rhythm.yaml", "    est_usd: 0.01\n", "    est_usd: 0\n",
     "kinds.chore.est_usd is above 0"),
    ("items: a playbook no kind runs as", "rhythm.yaml", "    runs_as: deep-research\n", "    runs_as: task\n", "no item kind runs as it"),
    ("privacy: the board queue in a project body", "rhythm.yaml",
     'home: "space board/queue.md"', 'home: "project Company, body, section QUEUE"', "private state lives only in the board space"),
    ("privacy: an ask written to a public artifact", "routines/board-review.yaml",
     "  - id: envelope\n    kind: question\n    writes: board-queue", "  - id: envelope\n    kind: question\n    writes: week-review",
     "an ask to the board is written to a private artifact"),
    ("privacy: a task granted the board space", "routines/community-desk.yaml",
     "        - space: product\n", "        - space: board\n", "granted the private board space"),
    ("privacy: a private file outside the board space", "routines/board-review.yaml",
     'path: "board/memos/{{week}}.md"', 'path: "company/memos/{{week}}.md"', "written only under board/"),
    ("privacy: a project that writes private state", "routines/week-plan.yaml",
     "  - id: week-sheet\n    kind: project\n    writes: week\n", "  - id: week-sheet\n    kind: project\n    writes: board-guidance\n",
     "is public and cannot hold private"),
    ("board: an ask with a default and no date", "routines/board-review.yaml", "    default_after_days: 3\n", "", "default_after_days"),
    ("board: an ask with neither default nor reserved", "routines/week-plan.yaml",
     "    writes: board-queue\n    reserved: true\n", "    writes: board-queue\n", "or reserved: true"),
    ("board: rights without a tell tier", "rhythm.yaml",
     "  tell:\n    - Fund urgent work from the reserve. Tell the board at once, in conversation.\n", "  told:\n    - Fund urgent work from the reserve. Tell the board at once, in conversation.\n",
     "rights.tell"),
    ("board: urgent work that is not told", "routines/community-desk.yaml",
     "    - Posting one urgent fix from the reserve for a broken core flow. A second is an ask.\n", "", "urgent work is told to the board"),
    ("board: a routine other than the kickoff waits on the owner", "rhythm.yaml",
     "kickoff: board-kickoff", "kickoff: week-plan", "only the kickoff waits on the owner"),
    ("money: urgent work above the reserve", "rhythm.yaml", "reserve_pct: 10", "reserve_pct: 2", "weekly reserve"),
    ("money: an envelope too small for the standing spend", "rhythm.yaml", "  lean: 60", "  lean: 10", "standing spend"),
    ("money: no envelope for a tier that has beats", "rhythm.yaml", "  lean: 60\n", "  swarm: 1500\n", "envelopes.lean is required"),
    ("money: a template over its routine's budget", "routines/community-desk.yaml", "budget_usd: 1.25", "budget_usd: 1", "budget"),
    ("schedules: a beat that fires twice inside 15 minutes", "rhythm.yaml", 'cron: "0 13 * * *"', 'cron: "*/10 13 * * *"', "15 minutes"),
    ("storage: two agents writing one path", "routines/growth-plan.yaml",
     "scout.md in a folder named\n      for today's date (YYYY-MM-DD) and your handle", "scout.md in a folder named\n      for today's date (YYYY-MM-DD)", "your handle"),
    ("wiring: a routine file removed", "routines/board-review.yaml", None, None, "has no file"),
]


def run(folder):
    args = [sys.executable, "-I", "-B", os.path.join(ROOT, "scripts", "klank-company-check"), os.path.join(folder, "rhythm.yaml"),
            "--routines", os.path.join(folder, "routines"),
            "--playbooks", os.path.join(ROOT, "skills", "klank-playbooks", "playbooks"),
            "--tools", os.path.join(ROOT, "test", "tool-names.json"),
            "--taxonomy", os.path.join(ROOT, "test", "taxonomy-paths.json")]
    done = subprocess.run(args, capture_output=True, text=True)
    return done.returncode, done.stderr


failed = 0
code, out = run(SRC)
print(("ok   " if code == 0 else "FAIL ") + "the skill as written passes: " + (out.strip().splitlines() or ["(no output)"])[-1])
failed += code != 0
scratch = tempfile.mkdtemp(prefix="klank-company-mutations-")
try:
    for rule, file, old, new, want in CASES:
        copy = os.path.join(scratch, "case")
        shutil.rmtree(copy, ignore_errors=True)
        shutil.copytree(SRC, copy)
        path = os.path.join(copy, file)
        if old is None:
            os.remove(path)
        else:
            text = open(path).read()
            if old not in text:
                print(f"FAIL {rule}: the mutation did not apply")
                failed += 1
                continue
            open(path, "w").write(text.replace(old, new, 1))
        code, out = run(copy)
        hit = [line for line in out.splitlines() if want in line]
        if code == 1 and hit:
            print(f"ok   {rule}\n       -> {hit[0][-150:]}")
        else:
            failed += 1
            print(f"FAIL {rule}: wanted {want!r}, got exit {code}: {out.strip()[:300]}")
finally:
    shutil.rmtree(scratch, ignore_errors=True)
print(f"{len(CASES)} mutations, {failed} failed")
sys.exit(1 if failed else 0)
