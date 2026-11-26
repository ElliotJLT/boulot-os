import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The handful of principles this person uses to decide what to go after.
 *
 * The vault already holds deal-breakers, which are constraints: the roles not
 * to write for. These are the opposite sign. A breaker rules something out; a
 * rule says what a good next step looks like when nothing is obviously wrong
 * with either option.
 *
 * Deliberately few. Three or four rules get applied; twelve get consulted once
 * and then quietly ignored, which is worse than none because the file still
 * looks like a decision was made.
 *
 * Each rule carries the date it was set. Rules change as a career does, and a
 * rule written two years ago that has not been revisited is evidence about the
 * past rather than an instruction about the present.
 */

export interface Rule {
  text: string;
  /** ISO date the rule was set or last revised, when the file records one. */
  since: string | null;
}

export interface Rules {
  rules: Rule[];
  markdown: string;
  updated: string | null;
}

/*
 * A trailing "(since YYYY-MM-DD)" or "— 2026-01-04" is the date.
 *
 * Parsed rather than required: the file has to stay writable by hand in a text
 * editor, so anything the parser cannot read degrades to a rule with no date
 * instead of an error.
 */
const SINCE = /[([—-]\s*(?:since\s*)?(\d{4}-\d{2}-\d{2})\s*[)\]]?\s*$/i;

/**
 * One rule per list item, under a "Rules" heading when the file has one.
 *
 * Without the heading check every list in the file becomes a rule, which is how
 * the first version of this turned a section explaining where the rules came
 * from into three more rules. A file people are meant to edit by hand will grow
 * notes, working, and lists of things considered and rejected; only the ones
 * under the heading are instructions.
 */
export function parseRules(markdown: string): Rule[] {
  const out: Rule[] = [];
  for (const line of scopeToRules(markdown).split("\n")) {
    const item = /^\s*(?:[-*+]|\d+\.)\s+(.*\S)\s*$/.exec(line);
    if (!item) continue;
    let text = item[1]!.trim();
    const m = SINCE.exec(text);
    const since = m ? m[1]! : null;
    if (m) text = text.slice(0, m.index).trim();
    // Strip the bold a heading-style rule tends to arrive wrapped in.
    text = text.replace(/^\*\*(.+?)\*\*:?\s*/, "$1: ").replace(/\s+/g, " ").trim();
    if (text) out.push({ text, since });
  }
  return out;
}

/** The block under a `# Rules` heading, or the whole file if there is not one. */
function scopeToRules(markdown: string): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => /^(#{1,6})\s*rules?\s*$/i.test(l.trim()));
  if (start === -1) return markdown;
  const depth = (/^(#{1,6})/.exec(lines[start]!.trim())?.[1] ?? "#").length;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => {
    const m = /^(#{1,6})\s/.exec(l.trim());
    return !!m && m[1]!.length <= depth;
  });
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

export function readRules(personDir: string): Rules | null {
  const file = join(personDir, "profile", "rules.md");
  if (!existsSync(file)) return null;
  const markdown = readFileSync(file, "utf8");
  return {
    rules: parseRules(markdown),
    markdown,
    updated: statSync(file).mtime.toISOString().slice(0, 10),
  };
}
