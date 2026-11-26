import { describe, expect, it } from "vitest";
import { familyOf, byFamily, advice, type FamilyStat } from "./titles.js";

/* Real titles out of a real vault, including the awkward ones. */
describe("familyOf", () => {
  it("reads the seat, not the last noun in the title", () => {
    expect(familyOf("Head of Product Engineering")).toBe("leadership");
    expect(familyOf("Tech and AI Lead")).toBe("leadership");
    expect(familyOf("AI Operations Lead")).toBe("leadership");
  });

  it("puts individual engineering seats together however they are dressed up", () => {
    expect(familyOf("Product Engineer")).toBe("engineer");
    expect(familyOf("Staff Product Engineer")).toBe("engineer");
    expect(familyOf("Founding Engineer")).toBe("engineer");
    expect(familyOf("Software Engineer")).toBe("engineer");
    expect(familyOf("AI Engineer")).toBe("engineer");
  });

  it("keeps product management apart from building", () => {
    expect(familyOf("Product Manager — Applied AI")).toBe("product");
    expect(familyOf("Senior Product Manager")).toBe("product");
    expect(familyOf("Head of Product")).toBe("leadership");
  });

  it("does not guess when there is nothing to go on", () => {
    expect(familyOf(null)).toBe("other");
    expect(familyOf("TBC — confirm role title")).toBe("other");
  });
});

const app = (role: string, stage = "applied", outcome: string | null = null) => ({
  role,
  stage,
  outcome,
});

describe("byFamily", () => {
  it("leaves leads and drafts out, the same as the funnel does", () => {
    const stats = byFamily([app("Product Engineer", "lead"), app("Product Engineer")], () => false);
    expect(stats[0]!.applied).toBe(1);
  });

  it("uses the interview test it is handed rather than inventing one", () => {
    const rows = [app("Product Engineer"), app("Product Engineer"), app("Tech and AI Lead")];
    const stats = byFamily(rows, (a) => a.role === "Tech and AI Lead");
    expect(stats.find((s) => s.family === "leadership")!.rate).toBe(1);
    expect(stats.find((s) => s.family === "engineer")!.rate).toBe(0);
  });
});

describe("advice", () => {
  const stat = (over: Partial<FamilyStat>): FamilyStat =>
    ({
      family: "engineer",
      label: "Engineer",
      applied: 10,
      interviewed: 1,
      rate: 0.1,
      offers: 0,
      ...over,
    }) as FamilyStat;

  it("stays quiet when a family has too few applications to mean anything", () => {
    expect(
      advice([
        stat({ family: "engineer", applied: 3, rate: 0 }),
        stat({ family: "leadership", label: "Lead, Head or Director", applied: 3, rate: 1 }),
      ]),
    ).toBeNull();
  });

  /*
   * The guard that matters. Six applications at 33% against six at 17% is one
   * extra reply, and a page that turns one reply into "stop applying for these"
   * is worse than a page that says nothing.
   */
  it("stays quiet when the gap is one lucky reply wide", () => {
    expect(
      advice([
        stat({ family: "engineer", applied: 6, interviewed: 1, rate: 1 / 6 }),
        stat({
          family: "leadership",
          label: "Lead, Head or Director",
          applied: 6,
          interviewed: 2,
          rate: 2 / 6,
        }),
      ]),
    ).toBeNull();
  });

  it("speaks when one family converts at more than twice the other, with volume behind it", () => {
    const out = advice([
      stat({ family: "engineer", applied: 20, interviewed: 2, rate: 0.1 }),
      stat({
        family: "leadership",
        label: "Lead, Head or Director",
        applied: 12,
        interviewed: 6,
        rate: 0.5,
      }),
    ]);
    expect(out).toMatch(/50%.*Lead, Head or Director.*10%.*Engineer/s);
  });

  it("never compares a family against itself", () => {
    expect(advice([stat({ applied: 20, rate: 0.4 })])).toBeNull();
  });
});
