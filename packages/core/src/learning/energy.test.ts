import { describe, expect, it } from "vitest";
import { startState, energyByFamily, energyHeadline, type EnergyRow } from "./energy.js";

const TODAY = new Date(2026, 8, 4); // 4 September 2026
const app = (role: string, stage: string, lastUpdated: string | null) =>
  ({ role, stage, lastUpdated, appliedDate: null });

describe("startState", () => {
  it("counts anything past drafting as sent", () => {
    expect(startState(app("Product Engineer", "applied", "2026-01-01"), TODAY)).toBe("sent");
    expect(startState(app("Product Engineer", "closed-lost", "2026-01-01"), TODAY)).toBe("sent");
  });

  it("counts a cold unsent draft as abandoned", () => {
    expect(startState(app("Product Engineer", "drafting", "2026-06-01"), TODAY)).toBe("abandoned");
  });

  /*
   * The guard the whole module depends on. Without it every draft opened this
   * week reads as a loss of interest, and a busy fortnight looks like a crisis.
   */
  it("holds a recent draft out rather than counting it either way", () => {
    expect(startState(app("Product Engineer", "drafting", "2026-09-01"), TODAY)).toBe("open");
    expect(startState(app("Product Engineer", "lead", "2026-08-30"), TODAY)).toBe("open");
  });

  it("cannot judge a draft with no date, so does not", () => {
    expect(startState(app("Product Engineer", "drafting", null), TODAY)).toBe("open");
  });
});

describe("energyByFamily", () => {
  const apps = [
    app("Product Manager", "drafting", "2026-05-01"),
    app("Senior Product Manager", "lead", "2026-05-02"),
    app("Product Manager", "applied", "2026-05-03"),
    app("Head of Operations", "applied", "2026-05-04"),
    app("Director of Operations", "applied", "2026-05-05"),
    app("Head of Product", "drafting", "2026-09-02"), // open, excluded
  ];

  it("excludes open drafts from the arithmetic", () => {
    const rows = energyByFamily(apps, TODAY);
    expect(rows.reduce((n, r) => n + r.started, 0)).toBe(5);
  });

  it("splits abandoned from sent within a family", () => {
    const pm = energyByFamily(apps, TODAY).find((r) => r.family === "product")!;
    expect([pm.started, pm.sent, pm.abandoned]).toEqual([3, 1, 2]);
    expect(pm.abandonRate).toBeCloseTo(2 / 3);
  });
});

describe("energyHeadline", () => {
  const row = (over: Partial<EnergyRow>): EnergyRow =>
    ({ family: "product", label: "Product Manager", started: 10, sent: 5, abandoned: 5, abandonRate: 0.5, ...over }) as EnergyRow;

  it("stays quiet without enough resolved starts", () => {
    expect(energyHeadline([row({ started: 4 }), row({ family: "leadership", started: 4, abandonRate: 0 })])).toBeNull();
  });

  it("stays quiet when one changed mind would close the gap", () => {
    expect(
      energyHeadline([
        row({ started: 8, abandoned: 2, abandonRate: 0.25 }),
        row({ family: "leadership", label: "Lead", started: 8, abandoned: 0, abandonRate: 0 }),
      ]),
    ).toBeNull();
  });

  it("speaks when the gap is wide and backed by real abandonments", () => {
    const out = energyHeadline([
      row({ started: 10, abandoned: 7, abandonRate: 0.7 }),
      row({ family: "leadership", label: "Lead, Head or Director", started: 10, abandoned: 1, abandonRate: 0.1 }),
    ]);
    expect(out).toMatch(/70%.*Product Manager.*10%.*Lead, Head or Director/s);
  });

  it("never compares a family with itself", () => {
    expect(energyHeadline([row({ started: 20, abandoned: 10 })])).toBeNull();
  });
});

describe("energyHeadline, the absent-signal case", () => {
  const row = (over: Partial<EnergyRow>): EnergyRow =>
    ({ family: "product", label: "Product Manager", started: 10, sent: 9, abandoned: 1, abandonRate: 0.1, ...over }) as EnergyRow;

  /*
   * The reading the gap test cannot reach. If nearly every draft opened also
   * gets sent there is no preference signal in the data, and the absence is
   * itself the finding rather than a reason to show nothing.
   */
  it("says so when almost nothing gets abandoned", () => {
    const out = energyHeadline([
      row({ started: 29, sent: 25, abandoned: 4, abandonRate: 4 / 29 }),
      row({ family: "leadership", label: "Lead", started: 22, sent: 20, abandoned: 2, abandonRate: 2 / 22 }),
    ]);
    expect(out).toMatch(/sent 45 of the 51 drafts/);
    expect(out).toMatch(/isn't filtering/);
  });

  it("prefers a real preference gap over the process observation", () => {
    const out = energyHeadline([
      row({ started: 10, sent: 3, abandoned: 7, abandonRate: 0.7 }),
      row({ family: "leadership", label: "Lead", started: 10, sent: 9, abandoned: 1, abandonRate: 0.1 }),
    ]);
    expect(out).toMatch(/walk away from 70%/);
  });

  it("stays quiet on too little data either way", () => {
    expect(energyHeadline([row({ started: 5, sent: 5, abandoned: 0, abandonRate: 0 })])).toBeNull();
  });
});
