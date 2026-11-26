import { familyOf, FAMILY_LABEL, type Family } from "./titles.js";

/**
 * What gets started and never sent.
 *
 * Every other number in this app is computed from applications that went out,
 * which means every one of them is measuring a decision made under pressure:
 * a deadline, a recruiter waiting, a month with no interviews. Sending is a
 * noisy signal about what somebody wants.
 *
 * Abandoning is not. Nobody sees a draft die. There is no cost to walking away
 * from one and no audience to justify it to, so the roles that get opened,
 * worked on and quietly left are the cleanest evidence in the vault about what
 * this person does not actually want.
 *
 * That is the same thing the energy exercises in career writing are reaching
 * for when they ask you to score your week in half-hour blocks. This does not
 * ask, because the vault already knows: it is the difference between the work
 * you reach for and the work you make yourself do.
 */

/** Untouched for this long with nothing sent, and it was not going to be. */
export const STALE_DAYS = 21;

interface Startable {
  role: string | null;
  stage: string;
  lastUpdated: string | null;
  appliedDate: string | null;
}

const UNSENT = new Set(["lead", "drafting"]);

function daysSince(iso: string | null, today: Date): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((today.getTime() - t) / 86_400_000);
}

/**
 * Three states, and the third one matters.
 *
 * A draft opened yesterday is not evidence of anything. Counting it as
 * abandoned would make every busy week look like a loss of interest, so recent
 * unsent work is held out of the arithmetic entirely rather than filed on
 * either side of it.
 */
export function startState(
  a: Startable,
  today: Date,
  staleDays = STALE_DAYS,
): "sent" | "abandoned" | "open" {
  if (!UNSENT.has(a.stage)) return "sent";
  const idle = daysSince(a.lastUpdated, today);
  if (idle === null) return "open";
  return idle > staleDays ? "abandoned" : "open";
}

export interface EnergyRow {
  family: Family;
  label: string;
  /** Sent plus abandoned. Open drafts are excluded: they have not resolved. */
  started: number;
  sent: number;
  abandoned: number;
  /** Share of resolved starts that never went out. */
  abandonRate: number;
}

export function energyByFamily<T extends Startable>(
  apps: T[],
  today: Date = new Date(),
  staleDays = STALE_DAYS,
): EnergyRow[] {
  const by = new Map<Family, EnergyRow>();
  for (const a of apps) {
    const state = startState(a, today, staleDays);
    if (state === "open") continue;
    const family = familyOf(a.role);
    const row =
      by.get(family) ??
      { family, label: FAMILY_LABEL[family], started: 0, sent: 0, abandoned: 0, abandonRate: 0 };
    row.started += 1;
    if (state === "sent") row.sent += 1;
    else row.abandoned += 1;
    by.set(family, row);
  }
  for (const r of by.values()) r.abandonRate = r.started ? r.abandoned / r.started : 0;
  return [...by.values()].sort((a, b) => b.started - a.started);
}

/**
 * One sentence, or silence.
 *
 * Quiet unless a family has enough resolved starts to survive one changed mind,
 * and unless the gap between the family walked away from most and the one
 * walked away from least is wide enough to act on. Telling someone they have
 * lost interest in a whole category of work on the strength of four drafts is
 * how a page like this does damage.
 */
export function energyHeadline(rows: EnergyRow[], minStarted = 6): string | null {
  const solid = rows.filter((r) => r.started >= minStarted && r.family !== "other");

  // The preference reading first: it is the more specific finding, and where a
  // real gap exists it says more than any observation about process.
  if (solid.length >= 2) {
    const most = [...solid].sort((a, b) => b.abandonRate - a.abandonRate)[0]!;
    const least = [...solid].sort((a, b) => a.abandonRate - b.abandonRate)[0]!;
    if (
      most.family !== least.family &&
      most.abandoned >= 3 &&
      most.abandonRate - least.abandonRate >= 0.25
    ) {
      return (
        `You walk away from ${Math.round(most.abandonRate * 100)}% of the "${most.label}" roles you start, ` +
        `and ${Math.round(least.abandonRate * 100)}% of the "${least.label}" ones. ` +
        `Nobody sees a draft die, so that gap is a cleaner signal about what you want than anything you have sent.`
      );
    }
  }

  /*
   * The other finding, and the one the gap test cannot reach.
   *
   * If almost every draft that gets opened also gets sent, there is no signal
   * here to read, and the absence is the point: nothing is being filtered at
   * the drafting stage. Either the deciding happens before a folder exists, or
   * it is not happening and everything that clears the deal-breakers gets
   * applied to. Worth saying plainly rather than showing an empty panel.
   */
  const started = rows.reduce((n, r) => n + r.started, 0);
  const abandoned = rows.reduce((n, r) => n + r.abandoned, 0);
  if (started >= 20 && abandoned / started < 0.2) {
    return (
      `You sent ${started - abandoned} of the ${started} drafts you finished with. ` +
      `Walking away is rare enough that the drafting stage isn't filtering anything, ` +
      `so whatever decides a role is worth applying to happens before a folder exists, or it isn't happening.`
    );
  }
  return null;
}
