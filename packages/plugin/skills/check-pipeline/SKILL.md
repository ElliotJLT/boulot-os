---
name: check-pipeline
description: Review the state of every live job application and say what to do next. Use when the user asks about their pipeline, what is stale, what needs chasing, or what to do today.
---

# Check pipeline

> **Where you are running.** Every path in this skill is relative to the job seeker's own folder: the one holding `cv-master.md` and `active/`. In the Boulot app you are already in it and you have the `boulot_*` tools. In a plain Claude Code session, find that folder first. If the vault holds more than one person, establish whose session this is before reading anything, and never open another person's folder. Without the app's tools: `date +%F` stands in for `boulot_today`, `WebFetch` for `boulot_fetch_job`, and the `pdf` skill for `boulot_render_pdf`. If that folder has a `CLAUDE.md`, it holds standing instructions for this person: follow them.

Report on the applications in the vault and force a priority call.

## Where the flags come from

The app computes them, so that the board and this report never disagree.

- **In the app** they arrive with the request.
- **In a Claude Code session** ask the running app. It listens on the port it printed at start (4319 unless that was changed):

  ```bash
  curl -s http://localhost:<port>/api/<PERSON>/board
  ```

  Use `applications[].flags2`, `nextActions` and `archivable` from the reply.
- **If the app is not running**, and only then, work them out from each `active/*/status.md` with the same thresholds: OVERDUE when `next_action_date` is in the past; NO_RESPONSE when `stage` is `applied` and nothing has moved in 14 days; STALE when nothing has moved in 21 days and no next action is set; DEAD when the stage is rejected, withdrawn or expired. Say that you computed them yourself.

A card is only as true as the last time someone updated it. If you can see the person's mail or calendar, check anything you are about to call stale against it first: a reply that was never logged is the commonest reason a card looks dead.

## Rules

- The flags (OVERDUE, STALE, NO_RESPONSE, DEAD) are computed by the app, not by
  you. Read them; do not recalculate them from dates yourself.
- **Three next actions maximum.** Never list twenty things. Present the top
  three and offer to show more.
- Be direct. If something has been ignored for four months, say so plainly
  rather than describing it as "worth revisiting".
- Do not edit `dashboard.md`. The app writes it from the status files.
