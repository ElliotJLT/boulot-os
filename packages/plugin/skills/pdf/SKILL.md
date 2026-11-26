---
name: pdf
description: Turn a tailored cv.md into the finished PDF and check that it fits. Use when the user asks for a PDF of a CV, or after tailoring a CV outside the Boulot app.
---

# Render a CV to PDF

> **Where you are running.** Every path in this skill is relative to the job seeker's own folder: the one holding `cv-master.md` and `active/`. In the Boulot app you are already in it and you have the `boulot_*` tools. In a plain Claude Code session, find that folder first. If the vault holds more than one person, establish whose session this is before reading anything, and never open another person's folder. Without the app's tools: `date +%F` stands in for `boulot_today`, `WebFetch` for `boulot_fetch_job`, and the `pdf` skill for `boulot_render_pdf`. If that folder has a `CLAUDE.md`, it holds standing instructions for this person: follow them.

There is one renderer, and it is the app's. It produces the house layout, writes `cv.html` and a `cv.fit.json` fit report beside the PDF, and tells you whether the CV fits.

## In the app
Call `boulot_render_pdf` with the path to `active/{company}/cv.md`.

## In a Claude Code session
Run the same renderer from wherever Boulot is installed (`~/boulot-os` unless it was cloned somewhere else). It needs Chrome on the machine.

```bash
node ~/boulot-os/packages/server/renderer/render-cv.mjs active/{company}/cv.md active/{company}/cv.pdf
```

## Read the fit report
- **Fits:** done. Say the page count.
- **Too long:** the report gives a character budget and names the heaviest section. Cut that many characters in one edit and render again. Do not shave and retry: the number is measured from the real layout.
- **No contact line:** the header is malformed. The headline must be wrapped in `**` and the contact line must be pipe-separated (see the `tailor-cv` skill). Fix that, then render.

If `cv.md` does not exist yet, say so and offer to tailor one. Never render a CV for one person from another person's folder.
