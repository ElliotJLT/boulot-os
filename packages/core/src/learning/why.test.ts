import { describe, expect, it } from "vitest";
import { classify, headline, tally, type WhyRow } from "./why.js";

/*
 * The strings below are real rejections, trimmed. A classifier over other
 * people's wording cannot be tested against invented wording: the whole risk is
 * that a pattern reads well and then misses the way an actual hiring manager
 * phrased it, and only the real sentences can catch that.
 */
const MARKER =
  "It was clear you have a lot of not just passion but also insights into how to build LLM experiences and evals. Unfortunately, though, we won't be moving forward with your application right now. When we looked at the skills our product engineering team needs right now and those strengths you'll bring to your next role, I don't think it's the right fit.";

const INCIDENT = "they wanted someone with more coding experience.";

const CALLOSUM =
  "We're hiring for very specific technical depth across a small number of roles right now, and after reviewing your application, have decided not to move forward this time.";

const JITTY =
  "They wanted someone without more technical experience, mentioned kubernetes and querying database. They said I came across as a more engineering minded pm than a product minded engineer.";

const CYBERSTAFF =
  "Spoke very highly of me but the role is in discovery right now as they are still deciding what they want. They felt they needed someone with a different background.";

const SOCIETIES =
  "Thanks so much for the prototype and detailed readme. However we felt the hierarchy of information didn't feel right and there were a few bits that could have been simplified. Ultimately, we have decided not to move you forward. This is primarily because we have hired someone in this role who has limited technical experience and so we are now looking for someone with a stronger technical background.";

const SYNTHESIA =
  "Thank you again for your interest in the role at Synthesia. After careful review, we've decided not to move forward with your candidacy at this time. We wish you the very best in your continued career journey.";

const FORGD =
  "No signal received. Fast no-interview rejection. No feedback, no interview, no recruiter contact. Do not infer a stated reason, none was given.";

const keys = (note: string) => classify(note).map((r) => r.key);

describe("classify", () => {
  it("catches engineering depth however it is phrased", () => {
    expect(keys(INCIDENT)).toContain("technical-depth");
    expect(keys(CALLOSUM)).toContain("technical-depth");
    expect(keys(JITTY)).toContain("technical-depth");
    expect(keys(SOCIETIES)).toContain("technical-depth");
  });

  it("reads a boilerplate no as giving no reason", () => {
    expect(keys(SYNTHESIA)).toEqual(["no-reason"]);
  });

  it("says no reason, and does not invent a quote, when told there was none", () => {
    const [r] = classify(FORGD);
    expect(r!.key).toBe("no-reason");
    expect(r!.quote).toBeNull();
  });

  it("separates a role in flux from a verdict on the person", () => {
    expect(keys(CYBERSTAFF)).toContain("role-undefined");
  });

  /*
   * The case the whole design turns on. This rejection says three things and a
   * classifier that picked one would have to rank them, which is where a
   * comfortable answer gets chosen over an accurate one.
   */
  it("keeps every reason a note gives rather than picking a winner", () => {
    const k = keys(SOCIETIES);
    expect(k).toContain("execution");
    expect(k).toContain("stronger-field");
    expect(k).toContain("technical-depth");
  });

  it("quotes the sentence that triggered the verdict", () => {
    const r = classify(INCIDENT).find((x) => x.key === "technical-depth");
    expect(r!.quote).toMatch(/more coding experience/i);
  });

  it("never quotes a markdown heading", () => {
    const structured = "## Stage Reached\n\nApplied to rejected, no interview, and no feedback was given at any point.";
    expect(classify(structured)[0]!.quote ?? "").not.toMatch(/^#/);
  });

  /*
   * Marker never uses the word technical. It says the skills the team needs are
   * not the strengths on offer, which on a Product Engineer role means the same
   * thing to the reader and does not mean the same thing to a counter. It has
   * to land somewhere other than silence, and somewhere other than the pile the
   * reader is already braced for.
   */
  it("does not mistake Marker's soft wording for silence", () => {
    expect(keys(MARKER)).toContain("skills-mismatch");
    expect(keys(MARKER)).not.toContain("no-reason");
  });

  it("does not quietly count a skills mismatch as a technical one", () => {
    expect(keys(MARKER)).not.toContain("technical-depth");
  });
});

describe("tally", () => {
  const rows: WhyRow[] = [
    { interviewed: true, reasons: classify(MARKER) },
    { interviewed: true, reasons: classify(SOCIETIES) },
    { interviewed: false, reasons: classify(INCIDENT) },
    { interviewed: false, reasons: classify(CALLOSUM) },
    { interviewed: false, reasons: classify(SYNTHESIA) },
  ];

  it("ranks by how often a reason recurs", () => {
    expect(tally(rows)[0]!.key).toBe("technical-depth");
  });

  it("tracks how many came from people who actually met you", () => {
    const t = tally(rows);
    // Societies is the only interviewer who named engineering depth; Marker
    // interviewed too but landed in the adjacent category, which is the point.
    expect(t.find((x) => x.key === "technical-depth")!.afterInterview).toBe(1);
    expect(t.find((x) => x.key === "skills-mismatch")!.afterInterview).toBe(1);
  });
});

describe("headline", () => {
  it("stays quiet on two data points", () => {
    const thin: WhyRow[] = [
      { interviewed: false, reasons: classify(INCIDENT) },
      { interviewed: false, reasons: classify(CALLOSUM) },
    ];
    expect(headline(thin)).toBeNull();
  });

  it("speaks once a reason has repeated three times", () => {
    const rows: WhyRow[] = [
      { interviewed: false, reasons: classify(INCIDENT) },
      { interviewed: false, reasons: classify(CALLOSUM) },
      { interviewed: false, reasons: classify(JITTY) },
    ];
    expect(headline(rows)).toMatch(/engineering depth in 3 of 3/i);
  });

  it("says how many of them had met you, when any had", () => {
    const rows: WhyRow[] = [
      { interviewed: true, reasons: classify(SOCIETIES) },
      { interviewed: false, reasons: classify(INCIDENT) },
      { interviewed: false, reasons: classify(CALLOSUM) },
    ];
    expect(headline(rows)).toMatch(/including 1 of the 1 who interviewed you/i);
  });

  it("never leads with the absence of a reason", () => {
    const silent: WhyRow[] = Array.from({ length: 4 }, () => ({
      interviewed: false,
      reasons: classify(SYNTHESIA),
    }));
    expect(headline(silent)).toBeNull();
  });
});
