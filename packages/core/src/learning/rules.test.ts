import { describe, expect, it } from "vitest";
import { parseRules } from "./rules.js";

describe("parseRules", () => {
  it("reads one rule per list item and ignores the prose around them", () => {
    const md = `# My rules\n\nWritten after a bad fortnight.\n\n- Learning: I want to be out of my depth\n- Build, don't advise\n\nRevisit these in January.`;
    expect(parseRules(md).map((r) => r.text)).toEqual([
      "Learning: I want to be out of my depth",
      "Build, don't advise",
    ]);
  });

  it("takes the date a rule was set, in either notation", () => {
    const md = "- Seek joy (since 2026-01-04)\n- Stay technical — 2025-11-20\n- No agencies";
    expect(parseRules(md).map((r) => r.since)).toEqual(["2026-01-04", "2025-11-20", null]);
  });

  it("strips the date from the rule's own text", () => {
    expect(parseRules("- Seek joy (since 2026-01-04)")[0]!.text).toBe("Seek joy");
  });

  it("unwraps a rule written as a bold heading", () => {
    expect(parseRules("- **Learning**: out of my depth or bored")[0]!.text).toBe(
      "Learning: out of my depth or bored",
    );
  });

  it("handles numbered lists, because people write them that way", () => {
    expect(parseRules("1. Follow the energy\n2. Keep the bar high")).toHaveLength(2);
  });

  /*
   * A file that is all prose is a file where somebody wrote about their rules
   * instead of setting any. Returning nothing is the honest reading.
   */
  it("returns nothing when the file never commits to a list", () => {
    expect(parseRules("I think what matters to me is learning and impact.")).toEqual([]);
  });
});

describe("scoping", () => {
  /*
   * The bug this exists for. A file people edit by hand grows notes, working,
   * and lists of things considered and rejected. The first version read a
   * section explaining where the rules came from as three more rules.
   */
  it("only reads the list under the Rules heading", () => {
    const md = [
      "# The rules I decide by",
      "Some framing prose.",
      "",
      "## Rules",
      "- Build, don't advise",
      "- Judgement is the job",
      "",
      "## Where these came from",
      "- Every 0-1 entry is a founding hire",
      "- The rejections cluster on stack requirements",
    ].join("\n");
    expect(parseRules(md).map((r) => r.text)).toEqual([
      "Build, don't advise",
      "Judgement is the job",
    ]);
  });

  it("falls back to the whole file when there is no Rules heading", () => {
    expect(parseRules("- Follow the energy\n- Be useful")).toHaveLength(2);
  });
});
