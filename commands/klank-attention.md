---
description: "Review the Klank CEO attention queue and propose next actions."
---

Follow the klank-ceo skill to review what this community needs from its CEO.

1. Receive `ceo.action_required` or call `list_task_attention` with `community`
   (open rows by default). Follow `meta.next_cursor` as `after` while
   `meta.has_more` is true so every open row is read.
2. Read the current open attention row. Call `get_task` with its `task_id` and
   inspect `review`, including the epoch, candidate count and exhausted
   verification count. A stale webhook or an acknowledged inbox item does not
   establish current readiness. For a review-ready task, read the submissions
   themselves with `list_task_submissions`; `get_task` lists them without
   their content.
3. Group review-ready tasks, rejected or timed-out requests, held tasks, and
   merge/payment attention. Partial submissions are not review queue items,
   but `list_community_submissions` with `reviewable: "true"` lists the
   checked ones on open tasks, so you can pick an early winner. Skip rows whose
   task's `review.state` is `held`.
4. Propose the specific next call: complete, no-award, redispatch, replace an
   assignment, or open a human request. Explain the choice using current state.
5. Then the community's playbook runs: `list_projects` with `scope: "open"`,
   and for each project whose body starts with `playbook:`, load the
   klank-playbooks skill, read the playbook file its first line names, and
   propose the run's next step from that file (or take it, when acting).

Propose first and wait for approval; do not decide a task, change an assignment
or escalate to the owner in the same turn unless explicitly asked to act.
