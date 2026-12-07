import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addBoard,
  boardsFor,
  slugGuesses,
  whoAnswers,
  answersSinceTaste,
  boardKey,
  decide,
  failuresToday,
  forgetPostings,
  holdCompanies,
  MAX_FAILURES,
  MAX_SHOWN,
  noteFailure,
  notifyNew,
  profileLanguages,
  readHeld,
  readSuggestions,
  saveRun,
  saveVerdicts,
  scoutState,
  sweepReport,
  variantOf,
  writeHeld,
  writeTaste,
  type Suggestion,
} from "./scout.js";

/*
 * A vault on disk and a job board in memory.
 *
 * The sweep reads files and three public feeds. Both are faked at the edge:
 * a temporary folder for the vault, and one Ashby board per company for the
 * feeds, so everything between them is the real code.
 */
let vault: string;
let boards: Record<string, Array<{ title: string; id: string; location?: string; publishedAt?: string }>>;
let online: boolean;

const P = "SAM";
const scout = (person = P) => join(vault, person, "scout");
const put = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2));
const stored = (person = P): Suggestion[] => JSON.parse(readFileSync(join(scout(person), "suggestions.json"), "utf8"));
const roles = (status: string, person = P) => stored(person).filter((s) => s.status === status).map((s) => s.role);

function person(name: string, filter: Record<string, unknown> | null, profile = "") {
  mkdirSync(join(vault, name, "active"), { recursive: true });
  mkdirSync(join(vault, name, "scout"), { recursive: true });
  if (profile) writeFileSync(join(vault, name, "profile.md"), profile);
  if (filter) put(join(vault, name, "scout", "filter.json"), filter);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00"));
  vault = mkdtempSync(join(tmpdir(), "boulot-scout-"));
  mkdirSync(join(vault, "shared", "scout"), { recursive: true });
  boards = {};
  online = true;
  forgetPostings();
  person(P, { include: "manager|strategist|lead" });
  vi.stubGlobal("fetch", async (url: string) => {
    const m = /api\.ashbyhq\.com\/posting-api\/job-board\/([^?]+)/.exec(String(url));
    const jobs = m && online ? boards[m[1]!] : undefined;
    if (!jobs) return { ok: false, json: async () => null };
    return {
      ok: true,
      json: async () => ({
        jobs: jobs.map((j) => ({
          title: j.title,
          jobUrl: `https://jobs.ashbyhq.com/${m![1]}/${j.id}`,
          location: j.location ?? "London",
          publishedAt: j.publishedAt ?? "2026-12-01",
        })),
      }),
    };
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  rmSync(vault, { recursive: true, force: true });
});

function open(list: typeof boards) {
  boards = list;
  put(join(vault, "shared", "scout", "boards.json"), {
    boards: Object.keys(list).map((slug) => ({ slug, name: slug.charAt(0).toUpperCase() + slug.slice(1) })),
  });
  forgetPostings();
}

describe("the day is done when something is saved, not when a run starts", () => {
  it("leaves the day open after a sweep that found postings", async () => {
    open({ acme: [{ title: "Deployment Strategist", id: "1" }] });
    const r = await sweepReport(vault, P);
    expect(r.read).toBe(true);
    expect(r.found).toHaveLength(1);
    expect(scoutState(vault, P).lastRun).toBeUndefined();
  });

  it("marks the day when verdicts are saved", async () => {
    open({ acme: [{ title: "Deployment Strategist", id: "1" }] });
    const { found } = await sweepReport(vault, P);
    saveVerdicts(vault, P, [{ id: found[0]!.id, show: false, stretch: "needs a clearance" }]);
    expect(scoutState(vault, P).lastRun).toBe("2026-12-07");
  });

  it("marks the day when the boards were read and nothing is waiting", async () => {
    open({ acme: [{ title: "Software Engineer", id: "1" }] });
    const r = await sweepReport(vault, P);
    expect(r).toEqual({ found: [], read: true });
    expect(scoutState(vault, P).lastRun).toBe("2026-12-07");
  });

  it("concludes nothing from a sweep no board answered", async () => {
    open({ acme: [{ title: "Deployment Strategist", id: "1" }] });
    online = false;
    const r = await sweepReport(vault, P);
    expect(r).toEqual({ found: [], read: false });
    expect(scoutState(vault, P).lastRun).toBeUndefined();
    // And the empty read is not kept: the next sweep, back online, sees the posting.
    online = true;
    expect((await sweepReport(vault, P)).found).toHaveLength(1);
  });

  it("does not mark the day for a save that matched nothing", () => {
    saveVerdicts(vault, P, [{ id: "nope", show: true, why: "x" }]);
    expect(scoutState(vault, P).lastRun).toBeUndefined();
  });

  it("counts failed runs for today only, up to the cap", () => {
    expect(failuresToday(vault, P)).toBe(0);
    noteFailure(vault, P);
    noteFailure(vault, P);
    expect(noteFailure(vault, P)).toBe(MAX_FAILURES);
    vi.setSystemTime(new Date("2026-12-08T08:00:00"));
    expect(failuresToday(vault, P)).toBe(0);
  });
});

describe("companies held back", () => {
  it("never finds a posting from a held company, and leaves the other person alone", async () => {
    person("ALEX", { include: "manager|strategist|lead" });
    writeHeld(vault, P, ["Acme"]);
    open({ acme: [{ title: "Deployment Strategist", id: "1" }], other: [{ title: "Delivery Lead", id: "2" }] });
    expect((await sweepReport(vault, P)).found.map((s) => s.company)).toEqual(["Other"]);
    expect((await sweepReport(vault, "ALEX")).found.map((s) => s.company).sort()).toEqual(["Acme", "Other"]);
  });

  it("drops what was found before the company was held", async () => {
    open({ acme: [{ title: "Deployment Strategist", id: "1" }] });
    await sweepReport(vault, P);
    writeHeld(vault, P, ["acme"]);
    expect((await sweepReport(vault, P)).found).toEqual([]);
    expect(stored()[0]).toMatchObject({ status: "skipped", stretch: "Held back: you said no to this company." });
  });

  it("holds under the board even when the answer was recorded under another name", async () => {
    open({ acme: [{ title: "Deployment Strategist", id: "1" }] });
    const { found } = await sweepReport(vault, P);
    saveVerdicts(vault, P, [{ id: found[0]!.id, show: true, why: "your work", company: "Fin (Acme)" }]);
    decide(vault, P, found[0]!.id, "no", "Company");
    expect(holdCompanies(vault, P, ["Fin (Acme)"]).added).toEqual(["Fin (Acme)"]);
    open({ acme: [{ title: "Deployment Strategist", id: "1" }, { title: "Delivery Lead", id: "9" }] });
    expect((await sweepReport(vault, P)).found).toEqual([]);
  });

  it("refuses a company the person has not said no to", async () => {
    open({ acme: [{ title: "Deployment Strategist", id: "1" }], other: [{ title: "Delivery Lead", id: "2" }] });
    const { found } = await sweepReport(vault, P);
    const acme = found.find((s) => s.company === "Acme")!;
    saveVerdicts(vault, P, found.map((s) => ({ id: s.id, show: true, why: "your work" })));
    decide(vault, P, acme.id, "no", "Company", "turned me down twice");
    expect(holdCompanies(vault, P, ["Acme", "Other", "Initech"])).toEqual({ added: ["Acme"], refused: ["Other", "Initech"] });
    expect(readHeld(vault, P)).toEqual(["Acme"]);
    // Proposing it again is not an error and not a duplicate.
    expect(holdCompanies(vault, P, ["acme"])).toEqual({ added: [], refused: [] });
  });

  it("keeps the title rules when the list is written, and takes the person's own edit as written", () => {
    expect(writeHeld(vault, P, [" Initech ", "initech", "", "Globex"])).toEqual(["Initech", "Globex"]);
    const file = JSON.parse(readFileSync(join(scout(), "filter.json"), "utf8"));
    expect(file).toEqual({ include: "manager|strategist|lead", holdCompanies: ["Initech", "Globex"] });
    expect(writeHeld(vault, P, [])).toEqual([]);
  });
});

describe("one job advertised several times", () => {
  it("reads a language or region tag, and nothing else, as a variant", () => {
    expect(variantOf("Product Manager, Agent Development (German speaking)")).toEqual({
      base: "Product Manager, Agent Development",
      tag: "German speaking",
    });
    expect(variantOf("Deployment Strategist (Must be in U.K.)").base).toBe("Deployment Strategist");
    expect(variantOf("AI Deployment Strategist (EMEA)").base).toBe("AI Deployment Strategist");
    expect(variantOf("Senior Product Manager (Growth)")).toEqual({ base: "Senior Product Manager (Growth)", tag: "" });
    expect(variantOf("Senior Product Manager (Licensing & Billing)").tag).toBe("");
    // A language nobody thought to list is still a language when the tag says "speaking".
    expect(variantOf("Strategist, Agent Development (Flemish speaking)").base).toBe("Strategist, Agent Development");
    expect(variantOf("Strategist, Agent Development (Klingon Speaker)").tag).toBe("Klingon Speaker");
    expect(variantOf("Coach (Public Speaking)").tag).toBe("");
  });

  it("keeps one of six, in a language from the profile", async () => {
    person(P, { include: "manager" }, "# Sam\n\n- Languages: French (native), English (native)\n- Sold into the German market\n");
    expect(profileLanguages(vault, P)).toEqual(["french", "english"]);
    open({
      sierra: ["German", "French", "Spanish", "Arabic", "Italian", "Japanese"].map((l, i) => ({
        title: `Product Manager, Agent Development (${l} speaking)`,
        id: String(i),
      })),
    });
    const { found } = await sweepReport(vault, P);
    expect(found.map((s) => s.role)).toEqual(["Product Manager, Agent Development (French speaking)"]);
    expect(roles("skipped")).toHaveLength(5);
  });

  it("keeps the version in the language they list first", async () => {
    person(P, { include: "strategist" }, "- Languages: French (native), English (native), Spanish (fluent)\n");
    open({
      sierra: [
        { title: "Strategist, Agent Development (Spanish speaking)", id: "1", publishedAt: "2026-12-05" },
        { title: "Strategist, Agent Development (French speaking)", id: "2", publishedAt: "2026-11-01" },
        { title: "Strategist, Agent Development (Flemish speaking)", id: "3", publishedAt: "2026-12-06" },
        { title: "Strategist, Agent Development", id: "4", publishedAt: "2026-12-06" },
      ],
    });
    expect((await sweepReport(vault, P)).found.map((s) => s.role)).toEqual(["Strategist, Agent Development (French speaking)"]);
  });

  it("prefers the untagged posting when no language matches, and keeps different jobs apart", async () => {
    open({
      acme: [
        { title: "Engagement Manager (Dutch speaking)", id: "1" },
        { title: "Engagement Manager", id: "2" },
        { title: "Product Manager (Growth)", id: "3" },
        { title: "Product Manager (Payments)", id: "4" },
      ],
    });
    const { found } = await sweepReport(vault, P);
    expect(found.map((s) => s.role).sort()).toEqual(["Engagement Manager", "Product Manager (Growth)", "Product Manager (Payments)"]);
  });

  it("does not offer another version of a job already answered", async () => {
    open({ acme: [{ title: "Engagement Manager (Spanish speaking)", id: "1" }] });
    const { found } = await sweepReport(vault, P);
    saveVerdicts(vault, P, [{ id: found[0]!.id, show: true, why: "your work" }]);
    decide(vault, P, found[0]!.id, "no");
    open({ acme: [{ title: "Engagement Manager (Spanish speaking)", id: "1" }, { title: "Engagement Manager (French speaking)", id: "2" }] });
    expect((await sweepReport(vault, P)).found).toEqual([]);
  });

  it("treats two companies with the same title as two jobs", async () => {
    open({ acme: [{ title: "Engagement Manager (London)", id: "1" }], other: [{ title: "Engagement Manager (London)", id: "2" }] });
    expect((await sweepReport(vault, P)).found).toHaveLength(2);
  });
});

describe("a small tray", () => {
  it("shows three from one run and leaves the fourth for the next", async () => {
    open({ acme: ["A", "B", "C", "D"].map((x, i) => ({ title: `${x} Lead`, id: String(i) })) });
    const { found } = await sweepReport(vault, P);
    const r = saveVerdicts(vault, P, found.map((s) => ({ id: s.id, show: true, why: "your work" })));
    expect(r).toEqual({ shown: MAX_SHOWN, skipped: 0, held: 1 });
    expect(roles("new")).toHaveLength(3);
    expect(roles("found")).toHaveLength(1);
    expect(stored().filter((s) => s.status === "new").every((s) => s.shown === "2026-12-07")).toBe(true);
  });

  it("takes an unanswered suggestion down ten days after it was shown", async () => {
    open({ acme: [{ title: "Delivery Lead", id: "1" }] });
    const { found } = await sweepReport(vault, P);
    saveVerdicts(vault, P, [{ id: found[0]!.id, show: true, why: "your work", stretch: "pay not stated" }]);
    vi.setSystemTime(new Date("2026-12-16T08:00:00"));
    await sweepReport(vault, P);
    expect(roles("new")).toEqual(["Delivery Lead"]);
    vi.setSystemTime(new Date("2026-12-17T08:00:00"));
    await sweepReport(vault, P);
    expect(stored()[0]).toMatchObject({ status: "skipped", stretch: "not answered" });
  });

  it("gives a suggestion shown before dates were kept its ten days from now", async () => {
    open({ acme: [{ title: "Delivery Lead", id: "1" }] });
    const { found } = await sweepReport(vault, P);
    put(join(scout(), "suggestions.json"), [{ ...found[0]!, status: "new", why: "your work", found: "2026-11-20" }]);
    await sweepReport(vault, P);
    expect(stored()[0]).toMatchObject({ status: "new", shown: "2026-12-07" });
  });
});

describe("the summary is owed after every answer", () => {
  async function answered() {
    open({ acme: [{ title: "Delivery Lead", id: "1" }, { title: "Deployment Strategist", id: "2" }] });
    const { found } = await sweepReport(vault, P);
    saveVerdicts(vault, P, found.map((s) => ({ id: s.id, show: true, why: "your work" })));
    return found;
  }

  it("counts every answer when no summary exists, and none once it is written", async () => {
    const found = await answered();
    decide(vault, P, found[0]!.id, "no", "Pay");
    expect(answersSinceTaste(vault, P)).toBe(1);
    vi.setSystemTime(new Date("2026-12-07T09:00:00"));
    writeTaste(vault, P, "No to pay under 80k.");
    utimesSync(join(scout(), "taste.md"), new Date(), new Date());
    expect(answersSinceTaste(vault, P)).toBe(0);
    vi.setSystemTime(new Date("2026-12-07T10:00:00"));
    decide(vault, P, found[1]!.id, "yes");
    expect(answersSinceTaste(vault, P)).toBe(1);
  });

  it("says how many are owed when a run saves without the summary, and none when it passes one", async () => {
    const found = await answered();
    decide(vault, P, found[0]!.id, "no", "Pay");
    expect(saveRun(vault, P, { verdicts: [] }, () => {}).tasteOwed).toBe(1);
    expect(saveRun(vault, P, { verdicts: [], taste: "No to pay under 80k." }, () => {}).tasteOwed).toBe(0);
    expect(readFileSync(join(scout(), "taste.md"), "utf8")).toBe("No to pay under 80k.\n");
  });
});

describe("saying that roles are waiting", () => {
  it("notifies once a day for each person, with the count", async () => {
    person("ALEX", { include: "lead" });
    const said: string[] = [];
    const notify = (m: string, sub: string) => said.push(`${m} | ${sub}`);
    open({ acme: ["A", "B", "C"].map((x, i) => ({ title: `${x} Lead`, id: String(i) })) });
    const mine = (await sweepReport(vault, P)).found;
    saveRun(vault, P, { verdicts: mine.slice(0, 2).map((s) => ({ id: s.id, show: true, why: "your work" })) }, notify);
    saveRun(vault, P, { verdicts: mine.slice(2).map((s) => ({ id: s.id, show: true, why: "your work" })) }, notify);
    const theirs = (await sweepReport(vault, "ALEX")).found;
    saveRun(vault, "ALEX", { verdicts: [{ id: theirs[0]!.id, show: true, why: "your work" }] }, notify);
    expect(said).toEqual(["2 new roles in Boulot | For Sam", "1 new role in Boulot | For Alex"]);
    vi.setSystemTime(new Date("2026-12-08T08:00:00"));
    expect(notifyNew(vault, P, 1, notify)).toBe(true);
  });

  it("says nothing when a run shows nothing", async () => {
    open({ acme: [{ title: "Delivery Lead", id: "1" }] });
    const { found } = await sweepReport(vault, P);
    const notify = vi.fn();
    saveRun(vault, P, { verdicts: [{ id: found[0]!.id, show: false }] }, notify);
    expect(notify).not.toHaveBeenCalled();
    expect(scoutState(vault, P).notified).toBeUndefined();
  });
});

describe("boardKey", () => {
  it("names the employer's board, whichever host carries it", () => {
    expect(boardKey("https://jobs.ashbyhq.com/n8n/abc")).toBe("ashbyhq.com/n8n");
    expect(boardKey("https://job-boards.eu.greenhouse.io/acme/jobs/1")).toBe("greenhouse.io/acme");
    expect(boardKey("https://jobs.lever.co/Acme/1")).toBe("lever.co/acme");
    expect(boardKey("https://www.intercom.com/careers/1?gh_jid=2")).toBe("intercom.com");
  });
});

describe("growing the list of boards", () => {
  it("guesses the slugs a company might use", () => {
    expect(slugGuesses("Solve Intelligence")).toEqual(["solveintelligence", "solve-intelligence", "solveintelligenceai", "solveintelligence-ai", "solveintelligencehq"]);
    expect(slugGuesses("Norm AI")).toEqual(["normai", "norm-ai", "norm"]);
    expect(slugGuesses("  ")).toEqual([]);
  });

  it("says which host answers for a slug", async () => {
    open({ acme: [{ title: "Delivery Lead", id: "1" }] });
    expect(await whoAnswers("acme")).toEqual([
      { ats: "ashby", count: 1, sample: ["Delivery Lead"], url: "https://jobs.ashbyhq.com/acme/1" },
    ]);
    expect(await whoAnswers("nobody")).toEqual([]);
  });

  it("appends once, keeps the file's note, and is read by the next sweep", async () => {
    open({ acme: [{ title: "Delivery Lead", id: "1" }], globex: [{ title: "Deployment Strategist", id: "2" }] });
    put(join(vault, "shared", "scout", "boards.json"), { note: "kept", boards: [{ slug: "acme", name: "Acme" }] });
    forgetPostings();
    expect((await sweepReport(vault, P)).found).toHaveLength(1);
    expect(addBoard(vault, "globex", "Globex")).toBe(true);
    expect(addBoard(vault, "globex", "Globex")).toBe(false);
    expect(JSON.parse(readFileSync(join(vault, "shared", "scout", "boards.json"), "utf8"))).toEqual({
      note: "kept",
      boards: [{ slug: "acme", name: "Acme" }, { slug: "globex", name: "Globex" }],
    });
    expect(boardsFor(vault)).toHaveLength(2);
    expect((await sweepReport(vault, P)).found.map((s) => s.company).sort()).toEqual(["Acme", "Globex"]);
  });
});
