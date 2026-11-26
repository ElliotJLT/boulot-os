/**
 * Which kind of job actually converts.
 *
 * The funnel says how many applications reached an interview. It cannot say
 * that the same person converts at one rate for roles titled "Product Engineer"
 * and a different rate for roles titled "Head of X", which is the difference
 * between a search that needs more effort and a search that needs a different
 * target. That is the one question on this page a person can act on the same
 * afternoon: not a skill to acquire over months, a filter to change tonight.
 *
 * The families are deliberately coarse. Job titles are marketing copy and a
 * finer taxonomy would produce a table of ones, which looks like data and
 * answers nothing.
 */

export type Family = "leadership" | "engineer" | "product" | "other";

export const FAMILY_LABEL: Record<Family, string> = {
  leadership: "Lead, Head or Director",
  engineer: "Engineer",
  product: "Product Manager",
  other: "Everything else",
};

/*
 * Order matters, and leadership wins ties on purpose.
 *
 * "Head of Product Engineering" contains the word engineer and is not an
 * engineering seat; the thing being tested is who the room expects you to be,
 * and a title starting with Head answers that before the noun at the end does.
 */
export function familyOf(role: string | null): Family {
  const r = (role ?? "").toLowerCase();
  if (!r.trim()) return "other";
  if (/\b(head|director|chief|vp|founding operator|lead)\b/.test(r)) return "leadership";
  if (/\b(engineer|engineering|developer)\b/.test(r)) return "engineer";
  if (/\b(product manager|product owner|pm)\b/.test(r) || /\bproduct\b/.test(r)) return "product";
  return "other";
}

export interface FamilyStat {
  family: Family;
  label: string;
  applied: number;
  interviewed: number;
  /** Share of that family's applications that reached an interview. */
  rate: number;
  /** Offers, which at these sample sizes is usually nought or one and still worth showing. */
  offers: number;
}

interface Applied {
  role: string | null;
  stage: string;
  outcome: string | null;
}

/**
 * Conversion by family, commonest first.
 *
 * `reached` is passed in rather than recomputed so this cannot drift from the
 * funnel's definition of an interview, which has already been wrong once.
 */
export function byFamily<T extends Applied>(
  apps: T[],
  reached: (a: T) => boolean,
): FamilyStat[] {
  const by = new Map<Family, FamilyStat>();
  for (const a of apps) {
    if (a.stage === "lead" || a.stage === "drafting") continue;
    const family = familyOf(a.role);
    const s =
      by.get(family) ??
      { family, label: FAMILY_LABEL[family], applied: 0, interviewed: 0, rate: 0, offers: 0 };
    s.applied += 1;
    if (reached(a)) s.interviewed += 1;
    if (a.outcome === "offer_accepted" || a.stage === "offer" || a.stage === "closed-won") {
      s.offers += 1;
    }
    by.set(family, s);
  }
  for (const s of by.values()) s.rate = s.applied ? s.interviewed / s.applied : 0;
  return [...by.values()].sort((a, b) => b.applied - a.applied);
}

/**
 * The one line worth acting on, or nothing.
 *
 * Silent unless both families being compared have enough applications behind
 * them to survive a single lucky reply, and unless the gap is wide enough to
 * be worth changing behaviour over. Telling someone mid-search to abandon a
 * whole category of job on the strength of six applications and a bad fortnight
 * is the kind of advice this page has no business giving.
 */
export function advice(stats: FamilyStat[], minApplied = 6): string | null {
  const solid = stats.filter((s) => s.applied >= minApplied && s.family !== "other");
  if (solid.length < 2) return null;

  const best = [...solid].sort((a, b) => b.rate - a.rate)[0]!;
  const worst = [...solid].sort((a, b) => a.rate - b.rate)[0]!;
  if (best.family === worst.family) return null;
  /*
   * Three guards, because two were not enough.
   *
   * At six applications a single extra reply moves the rate by seventeen
   * points, which was wider than the gap this used to require: the percentages
   * looked decisive and were one email apart. Requiring the winning family to
   * have three interviews of its own is the guard that actually bites, because
   * it is a floor on evidence rather than on arithmetic.
   */
  if (best.interviewed < 3) return null;
  if (best.rate < worst.rate * 2) return null;
  if (best.rate - worst.rate < 0.2) return null;

  return (
    `${Math.round(best.rate * 100)}% of your "${best.label}" applications reach an interview, ` +
    `against ${Math.round(worst.rate * 100)}% of "${worst.label}" ones, across ` +
    `${best.applied} and ${worst.applied} applications. Same CV, same person. ` +
    `The cheapest change available is which of those you send tomorrow.`
  );
}
