---
name: scout
description: Look for newly posted roles that suit this person and judge each one honestly, so they can say yes or no. Use when the user asks to search for jobs, find roles, see what is new, or when the daily search runs.
---

# Scout

> **Where you are running.** Every path in this skill is relative to the job seeker's own folder: the one holding `cv-master.md` and `active/`. In the Boulot app you are already in it and you have the `boulot_*` tools. In a plain Claude Code session, find that folder first. If the vault holds more than one person, establish whose session this is before reading anything, and never open another person's folder. If that folder has a `CLAUDE.md`, it holds standing instructions for this person: follow them.

Finding roles is two jobs. Code does the first: it reads employers' own job boards and picks out postings whose title and location match what this person asked for. You do the second, which is the one that needs judgement: read each posting, and say truthfully why it suits them and where it does not.

What you produce is a suggestion, not an application. Do not create a folder in `active/`, do not write a CV, do not research the company. If they say yes, `new-job` does all of that.

## Step 1: Get what is new

- **In the app:** call `boulot_scout_sweep`. It returns up to six postings not seen before, each with an id, plus every answer the person has given to earlier suggestions, their own summary of what they want, the companies held back, and how many answers they have given since that summary was last written.
- **In a Claude Code session:** ask the running app (the port it printed at start, 4319 unless changed):

  ```bash
  curl -s -X POST http://localhost:<port>/api/<PERSON>/scout/sweep
  ```

In a terminal the same things come back as `found`, `taste`, `held` and `answersSinceTaste`.

If nothing is new and there are no answers since the summary was written, say so in one line and stop. An empty search is a normal result, not a reason to widen it. If nothing is new but there are answers since the summary, skip to Step 5: the summary is still owed.

## Step 2: Read before you judge

Read `cv-master.md` and `profile.md` once. Then read each posting with `boulot_fetch_job` (or `WebFetch` outside the app). Judge from the posting's own text, never from its title: the title is what got it here, and titles lie in both directions.

One read per posting, and no web searches. The posting is the evidence. If it cannot be read, drop it and say so in `stretch`; do not go looking for a copy of it on another site, because a copy is how a closed role gets suggested.

Look for, in this order:

1. **A hard requirement they do not meet.** A professional qualification, a language, a clearance, a number of years far beyond theirs, a location they cannot work from. If there is one, it is not a suggestion: drop it (`show: false`) and say which requirement in `stretch`.
2. **Something their own answers rule out.** A reason they wrote in their own words counts for more than the taps beside it: "never customer success again" rules out a whole lane, where a "Kind of work" tap rules out one role. If they have said no three times to roles that are in the office five days, another one is not a suggestion. What they have written themselves about what they want outranks your reading of their answers.
3. **Whether the work is theirs.** What would they do all day, and have they done it? Their record is the evidence. A role that matches their title and none of their work is a no.

## Step 3: Write two lines for each one you keep

- **why:** why this person, from something they have actually done. Under 90 characters. "Your current job, aimed at law firms" is a why. "Great fit for your skills" is not.
- **stretch:** where it is a stretch, or what the posting does not say. Under 90 characters. There is always one. If you cannot find it you have not read closely: years asked for against years held, days in the office, a kind of customer they have never had, pay not stated.
- **lane:** two or three words for the kind of job ("legal AI operations", "government adoption"). Reuse the lanes already in their answers where one fits, so a pattern across answers means something.

Rules for both lines:

- Write to the person: "you" and "your", never "he", "she" or their name. They are the one reading the card.
- Use their own words for what they have done and never upgrade them. A founding hire is not a founder, leading a workstream is not running a company, and a number that is not in their record does not appear.

- Nothing invented. Every claim about the person is in `cv-master.md` or `profile.md`. Every claim about the job is in the posting. Pay is quoted from the posting or it is "not stated".
- Say what is true even when it is unflattering. A suggestion that hides its catch gets a yes, wastes an evening, and teaches them to distrust the next one.
- Plain words, no selling. They are deciding whether to read a job advert, not being pitched.

## Step 4: Fewer and better

Keep at most three from one search. If more than three survive, keep the three that differ most from each other, not the three most alike: answers to varied suggestions say more about what they want. Drop the rest with `show: false`. The app enforces the three: a fourth marked to show is not shown, it is read again tomorrow at the cost of another read.

If they have answered nothing yet, lean towards variety. If they have answered a lot, lean towards what they said yes to, with one that tests the edge of it.

## Step 5: Save, and say what you have learned

- **In the app:** call `boulot_scout_save` once, with a verdict for every posting the sweep returned.
- **In a Claude Code session:**

  ```bash
  curl -s -X POST -H 'Content-Type: application/json' \
    -d '{"verdicts":[{"id":"…","show":true,"company":"…","why":"…","stretch":"…","lane":"…"}],"taste":"…","holdCompanies":["…"]}' \
    http://localhost:<port>/api/<PERSON>/scout/save
  ```

**The summary is not optional.** If the sweep said there are answers since the summary was last written (any number above zero), you must pass `taste`, rewritten to take those answers in. Start from the summary they already have, because they may have corrected it by hand and what they wrote outranks your reading: keep their lines, change only what the new answers change. A few plain lines on what their answers show. "Yes to government and enablement work. No to five days in the office. Pay matters below £80k." Write only what the answers support, and write it so they can correct it, because they will read it and it is about them. If the save comes back saying the summary is still owed, call it again with an empty `verdicts` list and the `taste`. If the sweep said there are no answers since the summary, leave `taste` out: do not rewrite what they have not added to.

**Holding a company back.** A no about a role is about the role. A no about a company is about every role there, and the title filter cannot know that, so say it: pass the company in `holdCompanies` when either is true.

- Two of their answers say no to the same company.
- One answer's own note is plainly about the company and not the job: "been rejected by them several times", "anything Harvey, no", or the reason tapped is "Company".

Spell it as it appears in their answers. Never hold back a company they have not said no to: not because it resembles one they turned down, and not on your own reading of what they would want. The app checks each name against their answers and refuses any that fails. They can see the list on their board and take a company back off it, and from then on nothing from a held company is found, so do not propose one already on the list.

Finish with one line: how many you suggested and how many you dropped, and any company newly held back.

## Never

- Suggest a role you have not read.
- Suggest a role from a job aggregator. The employer's own page, or it does not exist.
- Use anything about another person in the vault, or offer a role to one person because of what another said.
- Create an application, a CV or a research file.
