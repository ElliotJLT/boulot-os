import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { peopleIn, readVault } from "@boulot/core";

/**
 * Finding roles, as opposed to applying for them.
 *
 * Two halves, kept apart on purpose.
 *
 * The sweep is code. It reads the public job-board feeds of a list of
 * companies, keeps a dated record of what is open, and picks out the postings
 * whose title and location match what one person has said they want. It costs
 * nothing to run, so it runs every day, and it never decides anything.
 *
 * The judgement is a model, through the `scout` skill: read the posting, read
 * the person's record, and say honestly why it fits and where it is a stretch,
 * or drop it. That costs usage, so it only ever sees what the sweep found new.
 *
 * Suggestions are not applications. They live in `{person}/scout/`, never in
 * `active/`, because a role nobody has said yes to is not a lead: the last time
 * unvetted roles were filed as cards, forty-five of them sat in the tracker for
 * months and had to be cleared out by hand.
 *
 * Employers' own feeds only. An aggregator's listing is a rumour about a
 * posting; six of them were checked against the employer the day this was
 * written and none could be confirmed open.
 */

export interface Posting {
  ats: "ashby" | "greenhouse" | "lever";
  org: string;
  company: string;
  title: string;
  location: string;
  team: string;
  published: string;
  pay: string;
  url: string;
}

export type SuggestionStatus = "found" | "new" | "yes" | "no" | "skipped";

export interface Suggestion {
  id: string;
  company: string;
  role: string;
  location: string;
  url: string;
  published: string;
  pay: string;
  /** The day the sweep first saw it. */
  found: string;
  status: SuggestionStatus;
  /** One line each, written by the scout skill and never by the sweep. */
  why?: string;
  stretch?: string;
  /** What kind of job this is, so a pattern in the answers means something. */
  lane?: string;
  /** Why not, in the person's own tap or words. This is what the next search learns from. */
  reason?: string;
  note?: string;
  decided?: string;
}

export interface ScoutFilter {
  /** Regex a title must match. */
  include: string;
  /** Regex that rules a title out. */
  exclude?: string;
  /** Regex a location must match. */
  where?: string;
}

interface Board {
  slug: string;
  name?: string;
}

const UA = { "User-Agent": "Mozilla/5.0 (Boulot job-board reader)", Accept: "application/json" };
const DEFAULT_WHERE = "london|united kingdom|\\buk\\b|england|edinburgh|remote.{0,12}(uk|europe|emea)";

/** The boards that answered on the first run. A vault's own list replaces this. */
const DEFAULT_BOARDS: Board[] = [
  { slug: "legora", name: "Legora" },
  { slug: "harvey", name: "Harvey" },
  { slug: "wordsmith", name: "Wordsmith" },
  { slug: "lawhive", name: "Lawhive" },
  { slug: "juro", name: "Juro" },
  { slug: "orbital", name: "Orbital" },
  { slug: "deepjudge", name: "DeepJudge" },
  { slug: "xapien", name: "Xapien" },
  { slug: "solveintelligence", name: "Solve Intelligence" },
  { slug: "openai", name: "OpenAI" },
  { slug: "anthropic", name: "Anthropic" },
  { slug: "cohere", name: "Cohere" },
  { slug: "elevenlabs", name: "ElevenLabs" },
  { slug: "synthesia", name: "Synthesia" },
  { slug: "faculty", name: "Faculty" },
  { slug: "aisi", name: "AI Security Institute" },
  { slug: "polyai", name: "PolyAI" },
  { slug: "dust", name: "Dust" },
  { slug: "granola", name: "Granola" },
  { slug: "attio", name: "Attio" },
  { slug: "cleo", name: "Cleo" },
];

const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const idOf = (url: string): string => createHash("sha1").update(url).digest("hex").slice(0, 12);
const norm = (s: string | null | undefined): string => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown) {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

async function getJson(url: string): Promise<any | null> {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/** One company, three possible hosts. Whichever answers is where they post. */
async function readBoard(b: Board): Promise<Posting[]> {
  const company = b.name ?? b.slug.replace(/(^|-)([a-z])/g, (_, a, c) => (a ? " " : "") + c.toUpperCase());
  const out: Posting[] = [];
  const [ashby, greenhouse, lever] = await Promise.all([
    getJson(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}?includeCompensation=true`),
    getJson(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs`),
    getJson(`https://api.lever.co/v0/postings/${b.slug}?mode=json`),
  ]);
  for (const j of ashby?.jobs ?? []) {
    if (j.isListed === false || !j.jobUrl) continue;
    const also = (j.secondaryLocations ?? []).map((x: any) => x?.location).filter(Boolean).join(", ");
    out.push({
      ats: "ashby",
      org: b.slug,
      company,
      title: String(j.title ?? "").trim(),
      location: [j.location, also].filter(Boolean).join(", "),
      team: j.department ?? "",
      published: String(j.publishedAt ?? "").slice(0, 10),
      pay: j.compensation?.compensationTierSummary ?? "",
      url: j.jobUrl,
    });
  }
  for (const j of greenhouse?.jobs ?? []) {
    if (!j.absolute_url) continue;
    out.push({
      ats: "greenhouse",
      org: b.slug,
      company,
      title: String(j.title ?? "").trim(),
      location: j.location?.name ?? "",
      team: "",
      published: String(j.first_published ?? j.updated_at ?? "").slice(0, 10),
      pay: "",
      url: j.absolute_url,
    });
  }
  if (Array.isArray(lever)) {
    for (const j of lever) {
      if (!j.hostedUrl) continue;
      out.push({
        ats: "lever",
        org: b.slug,
        company,
        title: String(j.text ?? "").trim(),
        location: [j.categories?.location, ...(j.categories?.allLocations ?? [])].filter(Boolean).join(", "),
        team: j.categories?.team ?? "",
        published: j.createdAt ? new Date(j.createdAt).toISOString().slice(0, 10) : "",
        pay: "",
        url: j.hostedUrl,
      });
    }
  }
  return out;
}

/*
 * One read serves everyone for half an hour.
 *
 * Two people share a vault, and the second sweep of the morning should not ask
 * thirty companies the same question again thirty seconds after the first.
 */
let cache: { at: number; postings: Promise<Posting[]> } | null = null;

export function boardsFor(vault: string): Board[] {
  const saved = readJson<{ boards?: Board[] }>(join(vault, "shared", "scout", "boards.json"), {});
  return saved.boards?.length ? saved.boards : DEFAULT_BOARDS;
}

async function allPostings(vault: string): Promise<Posting[]> {
  if (cache && Date.now() - cache.at < 30 * 60_000) return cache.postings;
  const boards = boardsFor(vault);
  const postings = (async () => {
    const out: Posting[] = [];
    // Eight at a time: polite to the hosts, and still done in a few seconds.
    for (let i = 0; i < boards.length; i += 8) {
      const chunk = await Promise.all(boards.slice(i, i + 8).map(readBoard));
      for (const c of chunk) out.push(...c);
    }
    return out;
  })();
  cache = { at: Date.now(), postings };
  const result = await postings;
  /*
   * The market, dated.
   *
   * No person is named in this file, which is what lets it be shared: it is
   * what employers have open, not what anyone thought of it. Counting these
   * files by week is the demand signal. Written once per sweep and overwritten
   * within a day, so a day has one record.
   */
  try {
    const where = new RegExp(DEFAULT_WHERE, "i");
    const dir = join(vault, "shared", "market");
    mkdirSync(dir, { recursive: true });
    const lines = result
      .filter((p) => where.test(p.location))
      .sort((a, b) => a.org.localeCompare(b.org) || a.title.localeCompare(b.title))
      .map((p) => JSON.stringify({ org: p.org, title: p.title, loc: p.location, dept: p.team, published: p.published, comp: p.pay, url: p.url, ats: p.ats }));
    if (lines.length) writeFileSync(join(dir, `${today()}-uk-postings.jsonl`), lines.join("\n") + "\n");
  } catch {
    /* the suggestions matter more than the ledger */
  }
  return result;
}

const scoutDir = (vault: string, person: string) => join(vault, person, "scout");

export function readFilter(vault: string, person: string): ScoutFilter | null {
  const f = readJson<ScoutFilter | null>(join(scoutDir(vault, person), "filter.json"), null);
  return f && typeof f.include === "string" && f.include.trim() ? f : null;
}

export function readSuggestions(vault: string, person: string): Suggestion[] {
  const list = readJson<Suggestion[]>(join(scoutDir(vault, person), "suggestions.json"), []);
  return Array.isArray(list) ? list : [];
}

function writeSuggestions(vault: string, person: string, list: Suggestion[]) {
  writeJson(join(scoutDir(vault, person), "suggestions.json"), list);
}

export function readTaste(vault: string, person: string): string {
  const f = join(scoutDir(vault, person), "taste.md");
  return existsSync(f) ? readFileSync(f, "utf8").trim() : "";
}

export function writeTaste(vault: string, person: string, text: string) {
  mkdirSync(scoutDir(vault, person), { recursive: true });
  writeFileSync(join(scoutDir(vault, person), "taste.md"), text.trim() + "\n");
}

export function scoutState(vault: string, person: string): { lastSweep?: string; lastRun?: string } {
  return readJson(join(scoutDir(vault, person), "state.json"), {});
}

function setState(vault: string, person: string, patch: { lastSweep?: string; lastRun?: string }) {
  writeJson(join(scoutDir(vault, person), "state.json"), { ...scoutState(vault, person), ...patch });
}

export function markRun(vault: string, person: string) {
  setState(vault, person, { lastRun: today() });
}

/**
 * Is this posting already somebody's business?
 *
 * Yours: you have a card for this exact role, live or filed, so suggesting it
 * is noise. The other person's: two people in one household should not be put
 * up against each other for a job by their own tool. If the other person is
 * already in process with the company, everything there is held back; if they
 * have only noted it as a lead, just that role is.
 */
function taken(vault: string, person: string, p: Posting): boolean {
  const same = (company: string | null | undefined, slug: string) => {
    const c = norm(company) || norm(slug);
    const names = [norm(p.company), norm(p.org)].filter(Boolean);
    return names.some((n) => c === n || (c.length > 3 && n.length > 3 && (c.startsWith(n) || n.startsWith(c))));
  };
  try {
    const mine = readVault(join(vault, person)).applications;
    if (mine.some((a) => same(a.company, a.slug) && norm(a.role) === norm(p.title))) return true;
    // Already talking to them. A second role at a company you are interviewing
    // with is theirs to raise, not something to apply for alongside.
    if (mine.some((a) => a.bucket === "active" && same(a.company, a.slug) && a.stage !== "lead" && a.stage !== "drafting")) return true;
    for (const other of peopleIn(vault)) {
      if (other === person) continue;
      const theirs = readVault(join(vault, other)).applications.filter((a) => a.bucket === "active");
      if (theirs.some((a) => same(a.company, a.slug) && (a.stage !== "lead" || norm(a.role) === norm(p.title)))) return true;
    }
  } catch {
    /* a vault that cannot be read holds nothing back */
  }
  return false;
}

/**
 * What is new for this person since the last look.
 *
 * Returns the unjudged postings, newest first and at most six. Anything already
 * seen keeps its record, so a role said no to is never offered again.
 *
 * Six, not twelve. The first real run read twelve and reported $2.36 of usage
 * for it, on an account two people share and with forty-five more waiting. Six
 * a morning clears a backlog in about a week instead of four days, and nothing
 * is lost by waiting: the rest stay found and take their turn, newest first.
 */
export const PER_RUN = 6;

export async function sweep(vault: string, person: string): Promise<Suggestion[]> {
  const filter = readFilter(vault, person);
  if (!filter) return [];
  const include = new RegExp(filter.include, "i");
  const exclude = filter.exclude ? new RegExp(filter.exclude, "i") : null;
  const where = new RegExp(filter.where || DEFAULT_WHERE, "i");

  const postings = await allPostings(vault);
  const list = readSuggestions(vault, person);
  const seen = new Set(list.map((s) => s.id));
  const open = new Set(postings.map((p) => idOf(p.url)));

  for (const p of postings) {
    const id = idOf(p.url);
    if (seen.has(id)) continue;
    if (!p.title || !where.test(p.location) || !include.test(p.title) || exclude?.test(p.title)) continue;
    if (taken(vault, person, p)) continue;
    seen.add(id);
    list.push({
      id,
      company: p.company,
      role: p.title,
      location: p.location,
      url: p.url,
      published: p.published,
      pay: p.pay,
      found: today(),
      status: "found",
    });
  }

  /*
   * A posting that has closed stops being a suggestion.
   *
   * Only for ones nobody has answered: a yes or a no is a fact about the
   * person and is kept whatever the employer does next.
   */
  const kept = postings.length ? list.filter((s) => !(s.status === "found" || s.status === "new") || open.has(s.id)) : list;
  writeSuggestions(vault, person, kept);
  setState(vault, person, { lastSweep: today() });
  return kept
    .filter((s) => s.status === "found")
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, PER_RUN);
}

export interface Verdict {
  id: string;
  /** False drops it without showing it: a hard requirement the person does not meet. */
  show: boolean;
  company?: string | undefined;
  why?: string | undefined;
  stretch?: string | undefined;
  lane?: string | undefined;
}

/** Record what the scout skill made of each posting it read. */
export function saveVerdicts(vault: string, person: string, verdicts: Verdict[]): { shown: number; skipped: number } {
  const list = readSuggestions(vault, person);
  let shown = 0;
  let skipped = 0;
  for (const v of verdicts) {
    const s = list.find((x) => x.id === v.id);
    if (!s || (s.status !== "found" && s.status !== "new")) continue;
    if (v.company?.trim()) s.company = v.company.trim();
    if (v.show && v.why?.trim()) {
      s.status = "new";
      s.why = v.why.trim();
      s.stretch = v.stretch?.trim() ?? "";
      if (v.lane?.trim()) s.lane = v.lane.trim();
      shown++;
    } else {
      s.status = "skipped";
      s.stretch = v.stretch?.trim() ?? s.stretch ?? "";
      skipped++;
    }
  }
  writeSuggestions(vault, person, list);
  return { shown, skipped };
}

/** The person's answer. The only thing in this file a person does. */
export function decide(
  vault: string,
  person: string,
  id: string,
  status: "yes" | "no",
  reason?: string,
  note?: string,
): Suggestion | null {
  const list = readSuggestions(vault, person);
  const s = list.find((x) => x.id === id);
  if (!s) return null;
  s.status = status;
  s.decided = today();
  if (reason?.trim()) s.reason = reason.trim();
  if (note?.trim()) s.note = note.trim();
  writeSuggestions(vault, person, list);
  return s;
}

/** A hand-written batch, loaded as if the skill had judged it. */
export function addJudged(vault: string, person: string, items: Array<Omit<Suggestion, "id" | "found" | "status">>): number {
  const list = readSuggestions(vault, person);
  let added = 0;
  for (const it of items) {
    const id = idOf(it.url);
    if (list.some((s) => s.id === id)) continue;
    list.push({ ...it, id, found: today(), status: "new" });
    added++;
  }
  writeSuggestions(vault, person, list);
  return added;
}
