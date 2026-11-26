import { describe, expect, it } from "vitest";
import { renderDashboard, DASHBOARD_MARK } from "../src/pipeline/dashboard.js";
import type { Application } from "../src/schema/status.js";

const app = (over: Partial<Application>): Application =>
  ({
    slug: "acme",
    company: "Acme",
    role: "Head of Things",
    stage: "applied",
    bucket: "active",
    appliedDate: "2026-11-01",
    lastUpdated: "2026-11-01",
    flags: {},
    warnings: [],
    ...over,
  }) as Application;

const today = new Date(2026, 10, 19);

describe("renderDashboard", () => {
  it("says it is generated, so nobody edits it by hand", () => {
    const md = renderDashboard("Ada", [], today);
    expect(md).toContain(DASHBOARD_MARK);
    expect(md).toContain("2026-11-19");
    expect(md).toContain("Nothing open.");
  });

  it("puts interviews above applications above leads", () => {
    const md = renderDashboard(
      "Ada",
      [
        app({ slug: "lead-co", company: "LeadCo", stage: "lead" }),
        app({ slug: "applied-co", company: "AppliedCo", stage: "applied" }),
        app({ slug: "int-co", company: "IntCo", stage: "interviewing" }),
      ],
      today,
    );
    expect(md.indexOf("IntCo")).toBeLessThan(md.indexOf("AppliedCo"));
    expect(md.indexOf("AppliedCo")).toBeLessThan(md.indexOf("LeadCo"));
    expect(md).toContain("## Open (3)");
  });

  it("keeps a pipe or a line break in a substage from breaking the table", () => {
    const md = renderDashboard("Ada", [app({ substage: "Round 2 | whiteboard\nwith Beth" })], today);
    const row = md.split("\n").find((l) => l.startsWith("| Acme"))!;
    expect(row.split("|").length).toBe(8);
    expect(row).toContain("Round 2 / whiteboard with Beth");
  });

  it("counts the archive by how each one ended, and leaves it out of Open", () => {
    const md = renderDashboard(
      "Ada",
      [
        app({ slug: "a", bucket: "archive", stage: "closed-lost", outcome: "rejected" }),
        app({ slug: "b", bucket: "archive", stage: "closed-lost", outcome: "rejected" }),
        app({ slug: "c", bucket: "archive", stage: "closed-lost", outcome: "ghosted" }),
        app({ slug: "d", bucket: "archive", stage: "interviewing", outcome: null }),
      ],
      today,
    );
    expect(md).toContain("## Open (0)");
    expect(md).toContain("## Archive (4)");
    expect(md).toContain("2 rejected, 1 ghosted, 1 no outcome recorded");
  });
});
