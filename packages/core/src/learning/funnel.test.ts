import { describe, expect, it } from "vitest";
import { buildFunnel } from "./funnel.js";
import type { Application } from "../schema/status.js";

const TODAY = new Date(2026, 7, 13); // 13 August 2026, local

/** Only the fields the funnel reads; the rest of Application is irrelevant here. */
const BASE = {
  slug: "x",
  stage: "applied",
  substage: null,
  outcome: null,
  appliedDate: "2026-07-01",
  lastUpdated: "2026-07-10",
  interviewDate: null,
  source: null,
  bucket: "active",
};

const with_ = (over: Partial<Application>): Application =>
  ({ ...BASE, ...over }) as unknown as Application;

const count = (apps: Application[], label: string) =>
  buildFunnel(apps, TODAY).stages.find((s) => s.label === label)!.count;

describe("reachedInterview", () => {
  /*
   * The regression this file exists for.
   *
   * An interview that ended in a rejection has stage closed-lost and a substage
   * naming the round ("Product"), so neither the stage set nor the substage
   * regex matches and the interview disappears from the funnel. The date is the
   * evidence that survives the outcome.
   */
  it("counts an interview that was later rejected, on the date alone", () => {
    const rejectedAfterInterview = with_({
      slug: "marker",
      stage: "closed-lost",
      substage: "Product",
      interviewDate: "2026-08-05",
    });
    expect(count([rejectedAfterInterview], "Interview")).toBe(1);
  });

  it("still counts a rejection with no interview date as not interviewed", () => {
    const rejectedFlat = with_({ slug: "callosum", stage: "closed-lost", substage: null });
    expect(count([rejectedFlat], "Interview")).toBe(0);
  });

  it("does not double count when stage and date both say interview", () => {
    const live = with_({ slug: "orbital", stage: "interviewing", interviewDate: "2026-07-31" });
    expect(count([live], "Interview")).toBe(1);
  });

  it("treats an interview as having reached screen too", () => {
    const rejectedAfterInterview = with_({
      slug: "artificial-societies",
      stage: "closed-lost",
      interviewDate: "2026-07-28",
    });
    expect(count([rejectedAfterInterview], "Screen")).toBe(1);
  });

  // A booked interview is activity, so it cannot also be silence.
  it("does not call an interviewed application ghosted", () => {
    const old = with_({ stage: "applied", interviewDate: "2026-01-05", lastUpdated: "2026-01-05" });
    expect(buildFunnel([old], TODAY).presumedGhosted).toBe(0);
  });
});

describe("applied", () => {
  it("leaves leads and drafts out of the denominator", () => {
    const apps = [
      with_({ slug: "sent", stage: "applied" }),
      with_({ slug: "cold-note", stage: "lead" }),
      with_({ slug: "half-written", stage: "drafting" }),
    ];
    const f = buildFunnel(apps, TODAY);
    expect(f.applied).toBe(1);
    expect(f.total).toBe(3);
  });

  it("keeps archived applications in the total", () => {
    const apps = [
      with_({ slug: "live", bucket: "active" } as Partial<Application>),
      with_({ slug: "done", bucket: "archive", stage: "closed-lost" } as Partial<Application>),
    ];
    expect(buildFunnel(apps, TODAY).applied).toBe(2);
  });
});

describe("offers that ended", () => {
  it("counts a rescinded offer as an offer and an interview, never as accepted", () => {
    const rescinded = with_({ slug: "multiverse", stage: "closed-lost", outcome: "offer_rescinded" });
    expect(count([rescinded], "Offer")).toBe(1);
    expect(count([rescinded], "Interview")).toBe(1);
    expect(count([rescinded], "Accepted")).toBe(0);
  });

  it("counts a declined offer as an offer", () => {
    const declined = with_({ stage: "closed-lost", outcome: "offer_declined" });
    expect(count([declined], "Offer")).toBe(1);
    expect(count([declined], "Accepted")).toBe(0);
  });
});
