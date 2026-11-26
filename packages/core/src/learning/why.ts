/**
 * What the rejections actually said, reduced to something countable.
 *
 * The screen this feeds used to be a list of company names and dates, which is
 * a filing cabinet rather than an answer. The reason is the only part with
 * anything in it, and one reason read on its own is an anecdote: the point of
 * the page is the reason that keeps coming back.
 *
 * Deterministic on purpose. The board, the funnel and this all work with no API
 * key, and a page that tells someone why their job search is failing should be
 * inspectable rather than a model's opinion. Every category below is a set of
 * patterns over the words the company actually wrote, and the sentence that
 * matched is returned with the verdict so the claim can be checked on sight.
 *
 * A note can match several. That is deliberate and it is not a bug to fix:
 * forcing one primary reason would mean choosing a precedence order, and the
 * tempting order is the one that confirms whatever the reader already suspects.
 */

export type ReasonKey =
  | "technical-depth"
  | "skills-mismatch"
  | "stronger-field"
  | "role-undefined"
  | "execution"
  | "no-reason";

export interface Reason {
  key: ReasonKey;
  /** What to call it on a page, in the second person. */
  label: string;
  /** The sentence from their note that matched, for showing next to the verdict. */
  quote: string | null;
}

interface Rule {
  key: ReasonKey;
  label: string;
  pattern: RegExp;
}

/*
 * Ordered for reading, not for precedence: every rule is tested against every
 * note. The wording here is taken from real rejections, so the patterns are
 * narrower than a general classifier would be, and that is the right trade.
 * A miss shows up as an untagged row, which is honest. A false positive shows
 * up as a confident wrong count, which is not.
 */
const RULES: Rule[] = [
  {
    key: "technical-depth",
    label: "Wanted more engineering depth",
    pattern:
      /\b(technical (depth|experience|background|skills)|more coding|coding experience|engineering (depth|experience|background)|hands[- ]on (coding|engineering)|stronger technical|deeper technical|technically stronger|kubernetes|more technical)\b/i,
  },
  {
    /*
     * Kept apart from technical depth, though they usually sit beside each
     * other on the same kind of role.
     *
     * The rejection that prompted this category never says "technical": it says
     * the skills the team needs are not the strengths on offer. Widening the
     * technical pattern to swallow that would have made the commonest reason
     * one notch commoner, which is precisely the direction a reader wants the
     * evidence to move and therefore the direction to refuse to move it.
     */
    key: "skills-mismatch",
    label: "Your strengths were a different shape",
    pattern:
      /\b(skills (our|the|we|my)[^.]{0,40}team needs|different background|different skill ?set|strengths you'?ll bring|not the right fit|wrong shape)\b/i,
  },
  {
    key: "stronger-field",
    label: "Someone else was further along",
    pattern:
      /\b(hired someone|already hired|another candidate|other candidates|others brought|stronger candidate|more experienced candidate|filled (the|this) role|went with someone)\b/i,
  },
  {
    key: "role-undefined",
    label: "The role itself was unsettled",
    pattern:
      /\b(in discovery|still deciding|still working out|role (has )?changed|rescoped|re-scoped|reshaped|on hold|paused the role|scope (has )?shifted|what they want)\b/i,
  },
  {
    key: "execution",
    label: "Feedback on the work you submitted",
    pattern:
      /\b(prototype|take[- ]home|the task|hierarchy of information|polish(ed)?|could have been simplified|whiteboard)\b/i,
  },
];

/** Explicitly told there was nothing, rather than merely told nothing. */
const NO_SIGNAL = /\b(no feedback|no signal|none was given|no reason (was )?given|no recruiter contact)\b/i;

/**
 * Split into sentences well enough to quote one back.
 *
 * Not a real sentence tokeniser and does not need to be: the job is to find a
 * quotable fragment, so over-splitting on an abbreviation costs a slightly
 * short quote and nothing else. Markdown bullets and headings are cut here too,
 * because the older outcome files are structured documents rather than an email
 * pasted in, and a heading is never the sentence worth showing.
 */
function sentences(note: string): string[] {
  return note
    .split("\n")
    .filter((line) => !/^\s*(#{1,6}\s|[-*]\s*\*\*)/.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[-*\s]+/, "").trim())
    .filter((s) => s.length > 12);
}

/** Every reason a note gives, with the words that gave it away. */
export function classify(note: string): Reason[] {
  const lines = sentences(note);
  const found: Reason[] = [];

  for (const rule of RULES) {
    if (!rule.pattern.test(note)) continue;
    const quote = lines.find((s) => rule.pattern.test(s)) ?? null;
    found.push({ key: rule.key, label: rule.label, quote: quote ? clip(quote) : null });
  }

  if (found.length === 0) {
    // Two different silences, deliberately given the same label. A form letter
    // and an explicit "they told us nothing" leave the reader in the same
    // position, and separating them would imply a difference that cannot be
    // acted on either way.
    return [
      {
        key: "no-reason",
        label: "No reason given",
        quote: NO_SIGNAL.test(note) ? null : clip(lines[0] ?? ""),
      },
    ];
  }
  return found;
}

/** Long enough to carry the meaning, short enough to sit on one row. */
function clip(s: string, max = 190): string {
  const t = s.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export interface ReasonTally {
  key: ReasonKey;
  label: string;
  count: number;
  /** How many of those came from someone who had actually met them. */
  afterInterview: number;
  /**
   * Days spent on applications that ended this way, summed.
   *
   * The number that makes this list worth ranking. Counting rejections treats a
   * form-letter no on the day of applying and a five-week process ending after
   * three interviews as one each, when the second one cost a month of a search
   * that has a mortgage attached to it. Ranking by days spent puts the reasons
   * in the order they actually charged for.
   */
  days: number;
}

export interface WhyRow {
  interviewed: boolean;
  reasons: Reason[];
  /** Applied to closed, in days. Null when either date is missing. */
  days?: number | null;
}

/** Counted by reason, commonest first, with interviews as the tie-break. */
export function tally(rows: WhyRow[]): ReasonTally[] {
  const by = new Map<ReasonKey, ReasonTally>();
  for (const row of rows) {
    for (const r of row.reasons) {
      const t =
        by.get(r.key) ?? { key: r.key, label: r.label, count: 0, afterInterview: 0, days: 0 };
      t.count += 1;
      if (row.interviewed) t.afterInterview += 1;
      t.days += row.days ?? 0;
      by.set(r.key, t);
    }
  }
  return [...by.values()].sort(
    (a, b) => b.count - a.count || b.afterInterview - a.afterInterview,
  );
}

/**
 * One sentence for the top of the page, and for the model's prompt.
 *
 * Both readers get the same computed line rather than each deriving its own
 * from the same prose, because two summaries of one dataset disagreeing in
 * public is worse than either being slightly blunt.
 *
 * Deliberately quiet below three. Two rejections agreeing is a coincidence with
 * a sample size, and telling someone mid-search that they have found their
 * fatal flaw on the strength of two data points is how a page like this does
 * harm.
 */
export function headline(rows: WhyRow[]): string | null {
  const counts = tally(rows).filter((t) => t.key !== "no-reason");
  const top = counts[0];
  if (!top || top.count < 3) return null;

  const met = rows.filter((r) => r.interviewed).length;
  const metShare =
    top.afterInterview > 0 && met > 0
      ? `, including ${top.afterInterview} of the ${met} who interviewed you`
      : "";
  return `${top.label.toLowerCase()} in ${top.count} of ${rows.length}${metShare}.`;
}
