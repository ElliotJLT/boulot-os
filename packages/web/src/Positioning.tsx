import { useEffect, useState } from "react";

interface Headline {
  text: string;
  usedIn: string[];
  reached: number;
}
interface Family {
  label: string;
  applied: number;
  interviewed: number;
  rate: number;
}
interface Reason {
  key: string;
  label: string;
  count: number;
  afterInterview: number;
}

/**
 * How to position yourself, on one screen.
 *
 * Everything here was already on the Profile page, spread across ten sections
 * of charts and tables that nobody opened. That page answered "what happened";
 * the question a person actually has before the next application is "so what
 * do I do", and it took reading all ten to work it out.
 *
 * So this is the reading, done. Four statements, each one a number from the
 * person's own applications or a rule in their own words, and nothing that is
 * not one of those. The charts are a tab away for anyone who wants the working.
 *
 * Laid out as panels across the full pane rather than a single column of text.
 * The first version was a 68-character column on a wide screen: correct, and
 * it left two thirds of the page empty while making you scroll for the rules.
 * The headline gets the width because it is a line of a CV and should be read
 * as one; the two numbers sit side by side because they are compared; the
 * rules are tiles because there are few of them and each stands alone.
 *
 * Small samples are said to be small, every time. A lean stated as a rule is
 * how someone rebuilds a search around three interviews.
 */
export function Positioning({ who }: { who: string }) {
  const [rules, setRules] = useState<Array<{ text: string; since: string | null }> | null>(null);
  const [headlines, setHeadlines] = useState<Headline[]>([]);
  const [families, setFamilies] = useState<Family[]>([]);
  const [outcomes, setOutcomes] = useState<{ reasons: Reason[]; rows: unknown[]; interviewed: number } | null>(null);

  useEffect(() => {
    const get = (path: string) => fetch(`/api/${who}/${path}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setRules(null);
    void get("rules").then((d) => setRules(d?.rules ?? []));
    void get("master").then((d) => setHeadlines(d?.works?.headlines ?? []));
    void get("board").then((d) => setFamilies(d?.families?.stats ?? []));
    void get("outcomes").then((d) => setOutcomes(d ? { reasons: d.reasons ?? [], rows: d.rows ?? [], interviewed: d.interviewed ?? 0 } : null));
  }, [who]);

  // A headline sent three times has a rate worth quoting. One sent once does not.
  const tried = headlines.filter((h) => h.usedIn.length >= 3);
  const lead = [...tried].sort((a, b) => b.reached / b.usedIn.length - a.reached / a.usedIn.length || b.usedIn.length - a.usedIn.length)[0];

  const sized = families.filter((f) => f.applied >= 10).sort((a, b) => b.rate - a.rate);
  const top = sized[0]?.rate ?? 0;

  const reason = outcomes?.reasons.find((r) => r.key !== "no-reason");
  const total = outcomes?.rows.length ?? 0;

  return (
    <div className="positioning">
      <p className="lede">
        What your own applications say about how to pitch the next one. The skills read all of this before they write
        anything. This page is so you can see it too.
      </p>

      <section className="pos-panel pos-lead">
        <h3>Lead with</h3>
        {lead ? (
          <>
            <blockquote>{lead.text}</blockquote>
            <p className="pos-foot">
              <span className="pos-stat">
                <b>{lead.reached}</b> of {lead.usedIn.length}
              </span>
              applications that opened with this reached an interview
              {tried.length > 1 ? `, the best of the ${tried.length} headlines you have sent three or more times.` : "."}
            </p>
          </>
        ) : (
          <p className="quiet">No headline has been sent three times yet, so there is nothing to compare.</p>
        )}
      </section>

      <div className="pos-pair">
        <section className="pos-panel">
          <h3>Aim at</h3>
          {sized.length ? (
            <>
              <ul className="pos-bars">
                {sized.map((f) => (
                  <li key={f.label} className={f.rate === top ? "best" : ""}>
                    <span className="name">{f.label}</span>
                    <span className="bar">
                      <i style={{ inlineSize: `${Math.round((f.rate / (top || 1)) * 100)}%` }} />
                    </span>
                    <span className="num">
                      <b>{f.interviewed}</b> of {f.applied}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="quiet">Reached an interview, by kind of role. A lean, not a rule: the numbers are small.</p>
            </>
          ) : (
            <p className="quiet">Not enough applications of any one kind yet to say where you do best.</p>
          )}
        </section>

        <section className="pos-panel">
          <h3>Expect to be asked about</h3>
          {reason ? (
            <>
              <p className="pos-big">{reason.label}</p>
              <p className="pos-foot">
                <span className="pos-stat">
                  <b>{reason.count}</b> of {total}
                </span>
                rejections with a reason on file
                {reason.afterInterview ? `, ${reason.afterInterview} from someone who had interviewed you.` : "."}
              </p>
              <p className="quiet">Answer it in the application before they raise it.</p>
            </>
          ) : (
            <p className="quiet">No rejection has a reason on file yet. When one comes with feedback, record it when you archive.</p>
          )}
        </section>
      </div>

      <section className="pos-panel">
        <h3>Decide by</h3>
        {rules === null ? null : rules.length ? (
          <ol className="pos-rules">
            {rules.map((r, i) => (
              <li key={r.text}>
                <span>{i + 1}</span>
                {r.text}
              </li>
            ))}
          </ol>
        ) : (
          <p className="quiet">
            No rules set yet. Tell Boulot the three or four things a good next job has to have, in your own words, and
            every role will be held against them.
          </p>
        )}
      </section>
    </div>
  );
}
