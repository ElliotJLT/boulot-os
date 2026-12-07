import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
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
  /** The moment of the answer, so it can be told apart from a summary written the same day. */
  decidedAt?: string;
  /** The day it went on the board. An unanswered suggestion expires ten days after this. */
  shown?: string;
}

export interface ScoutFilter {
  /** Regex a title must match. */
  include: string;
  /** Regex that rules a title out. */
  exclude?: string;
  /** Regex a location must match. */
  where?: string;
  /**
   * Companies this person has ruled out, as they would write them.
   *
   * A title filter cannot say "nothing from them", which is how a company that
   * had been answered no twice was suggested a third time. Added by the scout
   * skill only for a company the person has actually said no to, and by the
   * person themselves from the tray, where they can also take one back off.
   */
  holdCompanies?: string[];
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

const dayOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = (): string => dayOf(new Date());
const daysBetween = (from: string, to: string): number =>
  Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000);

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

/** Read the boards again on the next sweep. For a board just added, and for tests. */
export function forgetPostings() {
  cache = null;
}

export function boardsFor(vault: string): Board[] {
  const saved = readJson<{ boards?: Board[] }>(join(vault, "shared", "scout", "boards.json"), {});
  return saved.boards?.length ? saved.boards : DEFAULT_BOARDS;
}

/**
 * The slugs a company might post under, most likely first.
 *
 * A board's slug is whatever the company typed when it signed up: usually its
 * name run together, sometimes hyphenated, sometimes with "ai" or "hq" on the
 * end or left off. Guessing is cheap because a wrong guess simply does not
 * answer.
 */
export function slugGuesses(name: string): string[] {
  const words = name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const joined = words.join("");
  const out = [joined, words.join("-")];
  if (words.length > 1 && (words.at(-1) === "ai" || words.at(-1) === "hq")) out.push(words.slice(0, -1).join(""));
  else out.push(`${joined}ai`, `${joined}-ai`, `${joined}hq`);
  return [...new Set(out)];
}

/** Which of the three hosts carry a board under this slug, and a few titles to recognise it by. */
export async function whoAnswers(slug: string): Promise<Array<{ ats: Posting["ats"]; count: number; sample: string[]; url: string }>> {
  const postings = await readBoard({ slug });
  return (["ashby", "greenhouse", "lever"] as const)
    .map((ats) => {
      const mine = postings.filter((p) => p.ats === ats);
      return { ats, count: mine.length, sample: mine.slice(0, 3).map((p) => p.title), url: mine[0]?.url ?? "" };
    })
    .filter((x) => x.count > 0);
}

/**
 * Add one company to the list the sweep reads. False if it is already there.
 *
 * The first addition writes the whole list out, built-in boards included, so
 * the file is the list from then on and nothing drops off it.
 */
export function addBoard(vault: string, slug: string, name: string): boolean {
  const file = join(vault, "shared", "scout", "boards.json");
  const saved = readJson<Record<string, unknown>>(file, {});
  const boards = boardsFor(vault);
  if (boards.some((b) => b.slug === slug)) return false;
  writeJson(file, { ...saved, boards: [...boards, { slug, name }] });
  forgetPostings();
  return true;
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
  // A read that got nothing is the network being down, not the market being
  // empty. Keeping it would tell every sweep for half an hour that nothing is open.
  if (!result.length) cache = null;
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

export interface ScoutState {
  lastSweep?: string;
  /**
   * The last day the search finished: verdicts were saved, or there was
   * nothing to judge. Never the day a run merely started. It used to be, and a
   * run that died in a twenty-five second wake at 07:06 then counted as that
   * day's search, which is how thirty-four postings went unread for a fortnight.
   */
  lastRun?: string;
  /** Runs that ended today with nothing saved, so a broken login stops after three. */
  failed?: { day: string; count: number };
  /** The last day a "new roles" notification was posted for this person. */
  notified?: string;
}

export function scoutState(vault: string, person: string): ScoutState {
  return readJson(join(scoutDir(vault, person), "state.json"), {});
}

function setState(vault: string, person: string, patch: ScoutState) {
  writeJson(join(scoutDir(vault, person), "state.json"), { ...scoutState(vault, person), ...patch });
}

export function markRun(vault: string, person: string) {
  setState(vault, person, { lastRun: today() });
}

/** How many times the morning tries before leaving it until tomorrow. */
export const MAX_FAILURES = 3;

export function failuresToday(vault: string, person: string): number {
  const f = scoutState(vault, person).failed;
  return f && f.day === today() ? f.count : 0;
}

/** A run ended and saved nothing. Returns how many that makes today. */
export function noteFailure(vault: string, person: string): number {
  const count = failuresToday(vault, person) + 1;
  setState(vault, person, { failed: { day: today(), count } });
  return count;
}

/*
 * Companies held back.
 *
 * Kept in filter.json beside the title rules because it is the same kind of
 * thing: what the sweep lets through for this person. Read from the raw file,
 * so the list survives even if the title rule is taken out.
 */
function rawFilter(vault: string, person: string): Record<string, unknown> {
  const f = readJson<Record<string, unknown> | null>(join(scoutDir(vault, person), "filter.json"), null);
  return f && typeof f === "object" && !Array.isArray(f) ? f : {};
}

export function readHeld(vault: string, person: string): string[] {
  const h = rawFilter(vault, person).holdCompanies;
  return Array.isArray(h) ? h.filter((x): x is string => typeof x === "string" && Boolean(x.trim())).map((x) => x.trim()) : [];
}

/** Replace the list. This is the person's own edit, so it is taken as written. */
export function writeHeld(vault: string, person: string, names: string[]): string[] {
  const out: string[] = [];
  for (const n of names) {
    const name = String(n ?? "").trim();
    if (name && !out.some((x) => norm(x) === norm(name))) out.push(name);
  }
  writeJson(join(scoutDir(vault, person), "filter.json"), { ...rawFilter(vault, person), holdCompanies: out });
  return out;
}

/**
 * The scout skill's proposal, checked against the record.
 *
 * A model may only hold back a company this person has said no to. Anything
 * else is a guess about them, and a guess here is invisible: the role simply
 * never appears. Refused names are handed back so the skill can say so.
 */
export function holdCompanies(vault: string, person: string, names: string[]): { added: string[]; refused: string[] } {
  const saidNo = readSuggestions(vault, person).filter((s) => s.status === "no");
  const held = readHeld(vault, person);
  const added: string[] = [];
  const refused: string[] = [];
  for (const n of names) {
    const name = String(n ?? "").trim();
    if (!name) continue;
    if (held.some((h) => norm(h) === norm(name)) || added.some((h) => norm(h) === norm(name))) continue;
    if (saidNo.some((s) => norm(s.company) === norm(name))) added.push(name);
    else refused.push(name);
  }
  if (added.length) writeHeld(vault, person, [...held, ...added]);
  return { added, refused };
}

/** Which employer's board a link belongs to: the host, plus the company's slug where a host is shared. */
export function boardKey(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    const shared = /(^|\.)(ashbyhq\.com|greenhouse\.io|lever\.co)$/.test(host);
    const first = u.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
    return shared ? `${host.split(".").slice(-2).join(".")}/${first}` : host;
  } catch {
    return norm(url);
  }
}

const LANGUAGES = [
  "english", "french", "spanish", "german", "italian", "dutch", "portuguese", "arabic", "japanese", "korean",
  "chinese", "mandarin", "cantonese", "swedish", "norwegian", "danish", "finnish", "polish", "turkish", "hebrew",
  "hindi", "russian", "greek", "czech", "flemish", "catalan", "hungarian", "romanian", "ukrainian", "thai",
  "vietnamese", "indonesian", "malay",
];
const PLACES = [
  "emea", "apac", "amer", "americas", "latam", "dach", "nordics", "benelux", "mena", "uk", "uki", "us", "usa", "eu",
  "europe", "european", "global", "international", "london", "dublin", "paris", "berlin", "munich", "amsterdam",
  "madrid", "barcelona", "stockholm", "zurich", "edinburgh", "manchester", "new", "york", "nyc", "sf", "san",
  "francisco", "singapore", "tokyo", "sydney", "toronto", "dubai", "france", "germany", "spain", "italy",
  "netherlands", "ireland", "sweden", "japan", "korea", "india", "canada", "australia", "uae", "united", "kingdom",
  "states", "england", "scotland", "north", "south", "east", "west", "america", "asia", "africa", "middle",
];
const FILLER = [
  "speaking", "speaker", "speakers", "fluent", "native", "language", "market", "markets", "region", "based", "remote",
  "hybrid", "onsite", "only", "must", "be", "in", "and", "or", "the", "required",
];

/**
 * A title with its language or region tag taken off.
 *
 * "Product Manager, Agent Development (German speaking)" is one job advertised
 * six times, and each copy took a slot in a run of six. Only a bracket that is
 * nothing but a language or a place counts: "(Growth)" and "(Licensing &
 * Billing)" are different jobs and stay apart.
 */
export function variantOf(title: string): { base: string; tag: string } {
  const tags: string[] = [];
  const base = title
    .replace(/\s*[([]([^)\]]*)[)\]]/g, (whole, inner: string) => {
      const words = inner.toLowerCase().replace(/\./g, "").split(/[^a-z]+/).filter(Boolean);
      const known = words.some((w) => LANGUAGES.includes(w) || PLACES.includes(w));
      const only = words.every((w) => LANGUAGES.includes(w) || PLACES.includes(w) || FILLER.includes(w));
      // "(Flemish speaking)" is a language tag whether or not the language is on the list
      // above: the first live sweep kept it as a job of its own beside the French one.
      const speaking =
        words.length > 1 && words.length <= 4 && /^(speaking|speakers?)$/.test(words.at(-1)!) && !words.includes("public");
      if (!speaking && (!known || !only)) return whole;
      tags.push(inner.trim());
      return "";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { base: base || title, tag: tags.join(", ") };
}

/** The languages this person lists in their profile, lower case, in the order they list them. */
export function profileLanguages(vault: string, person: string): string[] {
  const f = join(vault, person, "profile.md");
  if (!existsSync(f)) return [];
  let under = false;
  const lines: string[] = [];
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (/^#+\s/.test(line)) under = /^#+\s*languages?\b/i.test(line);
    else if (under || /\blanguages?\s*:/i.test(line)) lines.push(line.toLowerCase());
  }
  const text = lines.join("\n");
  // Their order, because people put their strongest first: native French before fluent Spanish.
  return LANGUAGES.map((l) => ({ l, at: text.search(new RegExp(`\\b${l}\\b`)) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((x) => x.l);
}

/**
 * How many answers the summary has not seen.
 *
 * The summary in taste.md is what makes the next search different from the
 * last. For a fortnight it did not exist, so six answers changed nothing. The
 * number is counted here, by code, so writing it is no longer left to a model
 * noticing that it should.
 */
export function answersSinceTaste(vault: string, person: string): number {
  const answered = readSuggestions(vault, person).filter((s) => s.status === "yes" || s.status === "no");
  const f = join(scoutDir(vault, person), "taste.md");
  if (!existsSync(f)) return answered.length;
  const written = statSync(f).mtime;
  const writtenDay = dayOf(written);
  return answered.filter((s) => (s.decidedAt ? new Date(s.decidedAt) > written : (s.decided ?? "") > writtenDay)).length;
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
/** How many one run may put on the board. Three answered beats four ignored. */
export const MAX_SHOWN = 3;
/** Unanswered suggestions at which judging stops, so a queue is not made longer. */
export const WAITING_CAP = 6;
/** Days a suggestion waits for an answer before it is taken down. */
export const EXPIRE_DAYS = 10;

export interface Sweep {
  /** The unjudged postings to read now, newest first, at most PER_RUN. */
  found: Suggestion[];
  /** False when no board answered: the network, not the market. Nothing is concluded from it. */
  read: boolean;
}

export async function sweep(vault: string, person: string): Promise<Suggestion[]> {
  return (await sweepReport(vault, person)).found;
}

export async function sweepReport(vault: string, person: string): Promise<Sweep> {
  const filter = readFilter(vault, person);
  if (!filter) return { found: [], read: false };
  const include = new RegExp(filter.include, "i");
  const exclude = filter.exclude ? new RegExp(filter.exclude, "i") : null;
  const where = new RegExp(filter.where || DEFAULT_WHERE, "i");

  const postings = await allPostings(vault);
  const list = readSuggestions(vault, person);
  const seen = new Set(list.map((s) => s.id));
  const open = new Set(postings.map((p) => idOf(p.url)));

  /*
   * Held-back companies, by name and by board.
   *
   * By board as well because the skill writes a company's name as the company
   * does ("Fin (Intercom)"), which is not always what the board list calls it.
   * A no recorded under one name has to hold under the other.
   */
  const held = readHeld(vault, person).map(norm).filter(Boolean);
  const heldBoards = new Set(list.filter((s) => held.includes(norm(s.company))).map((s) => boardKey(s.url)));
  const isHeld = (company: string, org: string, url: string) =>
    held.length > 0 && (held.includes(norm(company)) || held.includes(norm(org)) || heldBoards.has(boardKey(url)));

  for (const p of postings) {
    const id = idOf(p.url);
    if (seen.has(id)) continue;
    if (!p.title || !where.test(p.location) || !include.test(p.title) || exclude?.test(p.title)) continue;
    if (isHeld(p.company, p.org, p.url)) continue;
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

  // Found before the company was held back: never read, so it is not judged now.
  for (const s of list) {
    if (s.status === "found" && isHeld(s.company, "", s.url)) {
      s.status = "skipped";
      s.stretch = "Held back: you said no to this company.";
    }
  }

  /*
   * One job advertised several times is one job.
   *
   * Postings from the same board whose titles differ only by a language or
   * region tag are grouped, and one is kept: the version in a language this
   * person lists if there is one, then the untagged one, then the newest. If a
   * version has already been shown or answered, the rest are not offered at
   * all: a no to the Spanish-speaking one was a no to the job.
   */
  const langs = profileLanguages(vault, person);
  const keyOf = (s: Suggestion) => `${boardKey(s.url)}|${norm(variantOf(s.role).base)}`;
  const rank = (s: Suggestion) => {
    const tag = variantOf(s.role).tag.toLowerCase();
    if (!tag) return 1;
    // Above the untagged posting, and higher the earlier the language comes in their profile.
    const at = langs.findIndex((l) => new RegExp(`\\b${l}\\b`).test(tag));
    return at < 0 ? 0 : 2 + (langs.length - at) / (langs.length + 1);
  };
  const settled = new Set(list.filter((s) => s.status === "new" || s.status === "yes" || s.status === "no").map(keyOf));
  const groups = new Map<string, Suggestion[]>();
  for (const s of list) {
    if (s.status !== "found") continue;
    const k = keyOf(s);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  for (const [k, group] of groups) {
    if (group.length < 2 && !settled.has(k)) continue;
    const keep = settled.has(k)
      ? null
      : [...group].sort((a, b) => rank(b) - rank(a) || b.published.localeCompare(a.published))[0]!;
    for (const s of group) {
      if (s === keep) continue;
      s.status = "skipped";
      s.stretch = keep ? `Same job as "${keep.role}", which is the one kept.` : "Another version of this job was already shown to you.";
    }
  }

  /*
   * A suggestion nobody answered comes down after ten days.
   *
   * Nine went up on the first day, and the rule that stops judging at six
   * waiting then stopped it for twelve days. A card that has sat for ten days
   * has been answered by being ignored; taking it down is what lets the next
   * ones through. One with no date was shown before dates were kept, and gets
   * its ten days from the first sweep that meets it.
   */
  for (const s of list) {
    if (s.status !== "new") continue;
    if (!s.shown) s.shown = today();
    else if (daysBetween(s.shown, today()) >= EXPIRE_DAYS) {
      s.status = "skipped";
      s.stretch = "not answered";
    }
  }

  /*
   * A posting that has closed stops being a suggestion.
   *
   * Only for ones nobody has answered: a yes or a no is a fact about the
   * person and is kept whatever the employer does next.
   */
  const kept = postings.length ? list.filter((s) => !(s.status === "found" || s.status === "new") || open.has(s.id)) : list;
  writeSuggestions(vault, person, kept);
  const found = kept
    .filter((s) => s.status === "found")
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, PER_RUN);
  const read = postings.length > 0;
  // The boards were read and nothing is waiting to be judged: today's search is done.
  setState(vault, person, { lastSweep: today(), ...(read && !found.length ? { lastRun: today() } : {}) });
  return { found, read };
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

/**
 * Record what the scout skill made of each posting it read.
 *
 * At most three go on the board from one call. A fourth marked to show is
 * left as found, unread as far as the record goes, and takes its turn in the
 * next run: nothing is lost and the tray stays short. Saving a verdict is what
 * makes today's search done.
 */
export function saveVerdicts(vault: string, person: string, verdicts: Verdict[]): { shown: number; skipped: number; held: number } {
  const list = readSuggestions(vault, person);
  let shown = 0;
  let skipped = 0;
  let held = 0;
  for (const v of verdicts) {
    const s = list.find((x) => x.id === v.id);
    if (!s || (s.status !== "found" && s.status !== "new")) continue;
    if (v.show && v.why?.trim() && s.status === "found" && shown >= MAX_SHOWN) {
      held++;
      continue;
    }
    if (v.company?.trim()) s.company = v.company.trim();
    if (v.show && v.why?.trim()) {
      if (s.status !== "new" || !s.shown) s.shown = today();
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
  if (shown + skipped + held > 0) markRun(vault, person);
  return { shown, skipped, held };
}

export type Notifier = (message: string, subtitle: string) => void;

/**
 * A macOS notification, and nothing on any other system.
 *
 * The text goes in as arguments, not into the script, so a name with a quote
 * in it cannot become AppleScript.
 */
export const macNotify: Notifier = (message, subtitle) => {
  if (process.platform !== "darwin") return;
  try {
    execFile(
      "/usr/bin/osascript",
      [
        "-e", "on run argv",
        "-e", 'display notification (item 1 of argv) with title "Boulot" subtitle (item 2 of argv)',
        "-e", "end run",
        "--", message, subtitle,
      ],
      { timeout: 10_000 },
      () => { /* a notification that fails is not worth a log line */ },
    );
  } catch {
    /* the suggestions are saved either way */
  }
};

/** Say that roles are waiting. Once a day for each person, however many runs save. */
export function notifyNew(vault: string, person: string, count: number, notify: Notifier = macNotify): boolean {
  if (count < 1 || scoutState(vault, person).notified === today()) return false;
  setState(vault, person, { notified: today() });
  // Two people can share this Mac's notifications, so say whose they are.
  const shared = peopleIn(vault).length > 1;
  const name = person.charAt(0).toUpperCase() + person.slice(1).toLowerCase();
  notify(`${count} new role${count === 1 ? "" : "s"} in Boulot`, shared ? `For ${name}` : "");
  return true;
}

export interface RunSave {
  verdicts: Verdict[];
  taste?: string | undefined;
  /** Companies the skill proposes holding back. Checked against the person's own answers. */
  holdCompanies?: string[] | undefined;
}

/**
 * Everything a scout run records, in one place, for the app's tool and for
 * the route a terminal session calls. `tasteOwed` is how many answers the
 * summary still has not taken in: above zero, the run is not finished.
 */
export function saveRun(vault: string, person: string, body: RunSave, notify: Notifier = macNotify) {
  const owed = answersSinceTaste(vault, person);
  const r = saveVerdicts(vault, person, body.verdicts);
  const wrote = Boolean(body.taste?.trim());
  if (wrote) writeTaste(vault, person, body.taste!);
  const hold = body.holdCompanies?.length ? holdCompanies(vault, person, body.holdCompanies) : { added: [], refused: [] };
  notifyNew(vault, person, r.shown, notify);
  return { ...r, tasteOwed: wrote ? 0 : owed, holdAdded: hold.added, holdRefused: hold.refused };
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
  s.decidedAt = new Date().toISOString();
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
    list.push({ ...it, id, found: today(), shown: today(), status: "new" });
    added++;
  }
  writeSuggestions(vault, person, list);
  return added;
}
