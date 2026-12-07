/**
 * Add a company to the boards the scout reads.
 *
 *   pnpm --filter @boulot/server add-board "Solve Intelligence"
 *   pnpm --filter @boulot/server add-board "Norm AI" --slug norm-ai
 *   pnpm --filter @boulot/server add-board "Acme" --dry
 *
 * It tries the slugs the company might post under against Ashby, Greenhouse
 * and Lever, prints which answered with a few of the titles found there, and
 * appends the company to shared/scout/boards.json. Employers' own boards only:
 * there is no aggregator here and this is not the place to add one.
 *
 * A slug is not a name. "norm" and "normai" can both answer and be different
 * companies, so when more than one guess answers nothing is written: read the
 * titles, then run it again with --slug.
 */
import { resolveVault } from "@boulot/core";
import { addBoard, boardsFor, slugGuesses, whoAnswers } from "../src/scout.js";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const at = args.indexOf("--slug");
const given = at >= 0 ? args[at + 1] : undefined;
const name = args.filter((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1)).join(" ").trim();

if (!name) {
  console.error('Usage: add-board "Company name" [--slug their-slug] [--dry]');
  process.exit(2);
}

const vault = resolveVault();
const guesses = given ? [given.toLowerCase()] : slugGuesses(name);
const hits: Array<{ slug: string; total: number }> = [];

for (const slug of guesses) {
  const answers = await whoAnswers(slug);
  if (!answers.length) {
    console.log(`  ${slug}: nothing on Ashby, Greenhouse or Lever`);
    continue;
  }
  for (const a of answers) {
    console.log(`  ${slug}: ${a.ats}, ${a.count} posting(s). ${a.sample.join(" | ")}`);
    console.log(`    ${a.url}`);
  }
  hits.push({ slug, total: answers.reduce((n, a) => n + a.count, 0) });
}

if (!hits.length) {
  console.log(`\nNo board found for "${name}". If you know their slug, pass it with --slug. Workday, iCIMS and the like cannot be read.`);
  process.exit(1);
}
if (hits.length > 1) {
  console.log(`\nMore than one slug answered. Check which is ${name} from the titles above, then run again with --slug.`);
  process.exit(1);
}

const { slug, total } = hits[0]!;
if (boardsFor(vault).some((b) => b.slug === slug)) {
  console.log(`\n${slug} is already in the list (${total} postings today).`);
} else if (dry) {
  console.log(`\nWould add ${name} as ${slug} (${total} postings today). Run without --dry to write it.`);
} else {
  addBoard(vault, slug, name);
  console.log(`\nAdded ${name} as ${slug} to ${vault}/shared/scout/boards.json. The next sweep reads it.`);
}
