---
name: archive
description: Close an application that has ended and keep what it taught. Use when a role is rejected, ghosted, withdrawn, declined or accepted, or when the user says to archive or clear out stale applications.
---

# Archive an application

> **Where you are running.** Every path in this skill is relative to the job seeker's own folder: the one holding `cv-master.md` and `active/`. In the Boulot app you are already in it and you have the `boulot_*` tools. In a plain Claude Code session, find that folder first. If the vault holds more than one person, establish whose session this is before reading anything, and never open another person's folder. Without the app's tools: `date +%F` stands in for `boulot_today`, `WebFetch` for `boulot_fetch_job`, and the `pdf` skill for `boulot_render_pdf`. If that folder has a `CLAUDE.md`, it holds standing instructions for this person: follow them.

Archiving is filing, not forgetting. The numbers that say what is working come almost entirely from applications that have already ended, so nothing is deleted and the outcome is recorded honestly.

## In the app
The board does this itself: the Archive button on a card moves the folder and asks how it ended. If the user is on the board, point them at it rather than doing it by hand.

## In a Claude Code session

### 1. How did it end?
One of: `rejected`, `ghosted`, `withdrawn`, `offer_declined`, `offer_accepted`, `offer_rescinded`, `never_applied`.

Check before you assume. A card that looks silent may have had a rejection or an interview invite that was never logged: if you can see the person's mail or calendar, look there first. Call it `ghosted` only when there was genuinely no reply.

Ask once, in one message, for anything only they know: how far it got, what landed, what did not. If they have nothing to add, that is fine. Never invent feedback: write "no signal received".

### 2. Move the folder
If the app is running, use its endpoint, because it merges safely when a folder of the same name is already in `archive/` and it rebuilds the person's memory afterwards:

```bash
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"outcome":"ghosted","notes":"<what was learned, or omit>"}' \
  http://localhost:<port>/api/<PERSON>/job/<slug>/archive
```

If it is not running: move `active/{slug}/` to `archive/{slug}/` (rename first if that name is taken, so an earlier application to the same company is not overwritten), then set `stage`, `outcome` and `last_updated` in its `status.md`.

### 3. Write down what it taught
Only when there is something real to say:
- `archive/{slug}/outcome.md`: what happened at this company. Stage reached, what worked, what did not.
- `profile/outcomes.md`: one dated entry. This is the log read before anything is written for the next application.
- `archive/learning.md`, if the person keeps one: add to its patterns and rules. A lesson has to be specific enough to change the next application. "Could have prepared better" is not a lesson.

### 4. Leave the dashboard alone
`dashboard.md` is written by the app from the status files. Do not edit it.

## Never
- Delete an application's files.
- Record an outcome you have not been told or seen.
- Write into another person's folder.
