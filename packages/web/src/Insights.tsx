import { useEffect, useState } from "react";
import { ActivityGrid, type Day } from "./Activity.grid.js";

/**
 * Where the numbers live.
 *
 * They were on the board, competing with the thing the board is for. A job
 * search is stressful enough without a conversion funnel sitting next to the
 * roles you have not heard back from. Here they can be looked at deliberately,
 * which is the only time they are useful.
 */

type Funnel = {
  applied: number;
  stages: Array<{ label: string; count: number; rate: number }>;
  medianDaysToClose: number | null;
  presumedGhosted: number;
  bySource: Array<{ source: string; applied: number; interviewed: number; rate: number }>;
};

type Activity = {
  grid: Day[];
  momentum: { today: number; week: number; streak: number; best: number };
};

type Families = {
  stats: Array<{
    family: string;
    label: string;
    applied: number;
    interviewed: number;
    rate: number;
    offers: number;
  }>;
  advice: string | null;
};

type Energy = {
  rows: Array<{
    family: string;
    label: string;
    started: number;
    sent: number;
    abandoned: number;
    abandonRate: number;
  }>;
  headline: string | null;
};

type Reason = { key: string; label: string; quote: string | null };

type Outcome = {
  slug: string;
  company: string | null;
  role: string | null;
  outcome: string | null;
  interviewed: boolean;
  date: string | null;
  appliedDate: string | null;
  days: number | null;
  stage: "applied" | "screen" | "interview";
  reasons: Reason[];
  note: string;
};

type Tally = {
  key: string;
  label: string;
  count: number;
  afterInterview: number;
  days: number;
};

type Outcomes = {
  interviewed: number;
  beforeInterview: number;
  headline: string | null;
  reasons: Tally[];
  maxDays: number;
  rows: Outcome[];
};

/** Days as a person says them, not as a number with a unit bolted on. */
function spell(days: number): string {
  if (days < 1) return "same day";
  if (days < 14) return `${days}d`;
  const w = Math.round(days / 7);
  return w < 9 ? `${w}w` : `${Math.round(days / 30.4)}mo`;
}

/* One colour per reason, and the same colour wherever that reason appears. */
const HUE: Record<string, string> = {
  "technical-depth": "var(--urgent)",
  "skills-mismatch": "var(--warn)",
  "stronger-field": "var(--accent)",
  "role-undefined": "var(--ink-2)",
  execution: "var(--accent-deep)",
  "no-reason": "var(--ink-3)",
};

export function Insights(
  { who, onClose, embedded }: { who: string; onClose?: () => void; /** Rendered inside Settings, which supplies its own header. */ embedded?: boolean },
) {
  const [f, setF] = useState<Funnel | null>(null);
  const [act, setAct] = useState<Activity | null>(null);
  const [out, setOut] = useState<Outcomes | null>(null);
  const [fam, setFam] = useState<Families | null>(null);
  const [nrg, setNrg] = useState<Energy | null>(null);
  /*
   * Ranked by what it cost by default, not by how often it happened.
   *
   * Five form letters and one five-week process are not the same finding, and
   * the count view says they are. The toggle stays because the count is still
   * the honest answer to "how many times did I hear this".
   */
  const [rank, setRank] = useState<"days" | "count">("days");

  useEffect(() => {
    fetch(`/api/${who}/board`)
      .then((r) => r.json())
      .then((b) => {
        setF(b.funnel);
        setAct(b.activity ?? null);
        setFam(b.families ?? null);
        setNrg(b.energy ?? null);
      })
      .catch(() => setF(null));
    fetch(`/api/${who}/outcomes`)
      .then((r) => r.json())
      .then(setOut)
      .catch(() => setOut(null));
  }, [who]);

  if (!f) return <main className="empty">No data yet.</main>;

  const max = Math.max(...f.stages.map((s) => s.count), 1);
  const ghostRate = f.applied ? Math.round((f.presumedGhosted / f.applied) * 100) : 0;

  return (
    <div className="insights">
      {!embedded && <header className="bench-top">
        <button className="back" onClick={onClose} title="Back to the board" aria-label="Back to the board">
          ←
        </button>
        <h2>Insights</h2>
        <span className="updated">from your files, nothing to fill in</span>
      </header>}

      {/*
        Effort first, then yield.
        
        The funnel says what the writing earned and is silent on whether any
        was done: a fortnight of sending nothing leaves every rate exactly
        where it was. This says what actually happened, and the two belong in
        one panel because either alone is misleading — a great conversion rate
        on four applications is not a good month.
      */}
      {act && act.grid.length > 0 && (
        <section className="card-panel wide activity-panel">
          <div className="activity-head">
            <h3>What you sent</h3>
          </div>
          <div className="activity-body">
            <div className="activity-chart">
              <ActivityGrid days={act.grid} />
              <div className="grid-key">
                <span>less</span>
                {[0, 1, 2, 3, 4].map((l) => (
                  <span key={l} className={`grid-day lvl-${l}`} />
                ))}
                <span>more</span>
              </div>
            </div>
            <dl className="momentum">
              <div>
                <dt>today</dt>
                <dd>{act.momentum.today}</dd>
              </div>
              <div>
                <dt>this week</dt>
                <dd>{act.momentum.week}</dd>
              </div>
              <div>
                <dt>day streak</dt>
                <dd>{act.momentum.streak}</dd>
              </div>
              <div>
                <dt>reached interview</dt>
                <dd>
                  {f.applied
                    ? `${Math.round(((f.stages.find((s) => s.label === "Interview")?.count ?? 0) / f.applied) * 100)}%`
                    : "—"}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      )}

      {/*
        Why they said no, above the funnel rather than below it.

        The counts were already here and were never the thing worth reading. A
        rejection after an interview is somebody's considered judgement about
        you, and three of those agreeing is the most useful signal this app can
        show. Interviewed first, because a no from a filter you never spoke to
        says more about the spec than about the person reading this page.
      */}
      {out && out.rows.length > 0 && (
        <section className="card-panel wide">
          <div className="activity-head">
            <h3>Why they said no</h3>
            {/*
              Spelled out because the two numbers on this page that look like
              they disagree are this one and the funnel's interview count. Ten
              people interviewed you; three of them wrote down why they passed.
              The gap is unrecorded outcomes, not a contradiction, and a reader
              cannot be expected to work that out from two bare integers.
            */}
            <span className="updated">
              {out.rows.length} of your rejections have a reason on file,{" "}
              {out.interviewed} from someone who interviewed you
            </span>
          </div>

          {/* The answer, before any of the evidence for it. */}
          {out.headline && <p className="why-headline">{out.headline}</p>}

          <div className="why-top">
            {/*
              Counted by reason rather than by company, because the company is
              not the variable. A row can appear under two reasons: a rejection
              that named three things is three pieces of information, and
              picking one would mean choosing which, and that choice is where a
              search starts confirming what it already believed.
            */}
            <div className="why-themes">
              <div className="why-themes-head">
                <h4>Themes</h4>
                <button className="why-rank" onClick={() => setRank(rank === "days" ? "count" : "days")}>
                  {rank === "days" ? "Time spent chasing" : "How often you heard it"}
                </button>
              </div>
              <ul className="why-tally">
                {[...out.reasons]
                  .sort((a, b) => (rank === "days" ? b.days - a.days || b.count - a.count : 0))
                  .map((t) => {
                    const top = Math.max(
                      ...out.reasons.map((x) => (rank === "days" ? x.days : x.count)),
                      1,
                    );
                    const v = rank === "days" ? t.days : t.count;
                    return (
                      <li key={t.key}>
                        <span
                          className="why-bar"
                          style={{ inlineSize: `${(v / top) * 100}%`, background: HUE[t.key] }}
                        />
                        <span className="why-dot" style={{ background: HUE[t.key] }} />
                        <span className="why-tally-label">{t.label}</span>
                        <span className="why-tally-count">
                          {rank === "days" ? spell(t.days) : t.count}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>

            {/*
              What it cost per time it happened, which is the reading the
              ranked list cannot give on its own.

              Five cheap rejections outrank two expensive ones on both count and
              total, and the two expensive ones are the ones that ate a month.
              Whichever way the list is sorted, one of those facts is hidden, so
              it is stated in words instead of encoded in a third chart.
            */}
            <div className="why-read">
              {(() => {
                const real = out.reasons.filter((t) => t.key !== "no-reason" && t.days > 0);
                if (real.length < 2) return null;
                const dear = [...real].sort((a, b) => b.days / b.count - a.days / a.count)[0]!;
                const often = [...real].sort((a, b) => b.count - a.count)[0]!;
                if (dear.key === often.key) return null;
                return (
                  <p>
                    <strong>{often.label.toLowerCase()}</strong> is what you hear most,{" "}
                    {often.count} times. But <strong>{dear.label.toLowerCase()}</strong> costs{" "}
                    {spell(Math.round(dear.days / dear.count))} each time against{" "}
                    {spell(Math.round(often.days / often.count))}, and{" "}
                    {dear.afterInterview === dear.count ? "every one of those" : `${dear.afterInterview} of ${dear.count}`}{" "}
                    came from someone who had met you. The cheap rejections name a
                    missing skill. The expensive ones take three weeks to say you
                    were the wrong shape.
                  </p>
                );
              })()}
            </div>
          </div>

          {/*
            The evidence, folded away.

            Ten quotes was the largest block on the page and the least often
            read: it is what you check when you doubt the finding above, not
            what you come here for. Open by default it buried the funnel, the
            sources and everything else under other people's prose.
          */}
          <details className="why-all">
            <summary>
              Read the {out.rows.length} in their own words
            </summary>
            <div className="why-group">
              {out.rows.map((r) => {
                const quoted = r.reasons.find((x) => x.quote)?.quote ?? null;
                return (
                  <details key={r.slug} className="why-row">
                    <summary>
                      <span className="why-line">
                        <span className="why-who">
                          <strong>{r.company ?? r.slug}</strong>
                          <span className="why-role">{r.role}</span>
                          {r.interviewed && <span className="why-met" title="You interviewed for this one">met you</span>}
                          {r.days !== null && <span className="why-ran">{spell(r.days)}</span>}
                          <span className="why-date">{r.date}</span>
                        </span>
                        <span className="why-quote">
                          {quoted ?? <em className="why-silent">Nothing said, beyond no.</em>}
                        </span>
                        <span className="why-tags">
                          {r.reasons.map((x) => (
                            <span key={x.key} className={`why-tag t-${x.key}`}>
                              {x.label}
                            </span>
                          ))}
                        </span>
                      </span>
                    </summary>
                    <p className="why-note">{r.note}</p>
                  </details>
                );
              })}
            </div>
          </details>
        </section>
      )}

      {/*
        The only part of this page that is not diagnosis.

        Everything above explains what went wrong, which is worth knowing and
        cannot be done anything with tonight. This says which kind of role the
        same CV converts on, which can. It sits directly under the reasons
        because it is the answer to them: the reasons are mostly about a seat
        the applications keep asking for.
      */}
      {fam && fam.stats.length > 1 && (
        <section className="card-panel wide">
          <div className="activity-head">
            <h3>What to change</h3>
            <span className="updated">same CV, different rooms</span>
          </div>
          {fam.advice ? (
            <p className="why-headline">{fam.advice}</p>
          ) : (
            <p className="note">
              Not enough yet to call a difference between the kinds of role you apply
              for. This fills in once one of them has three interviews behind it.
            </p>
          )}
          <table className="md-table fam-table">
            <thead>
              <tr>
                <th>Kind of role</th>
                <th>Applied</th>
                <th>Reached interview</th>
                <th>Offers</th>
              </tr>
            </thead>
            <tbody>
              {fam.stats.map((s) => (
                <tr key={s.family}>
                  <td>{s.label}</td>
                  <td>{s.applied}</td>
                  <td>
                    {s.interviewed} <em className="pct">{(s.rate * 100).toFixed(0)}%</em>
                  </td>
                  <td>{s.offers || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/*
        What was started and never sent.

        Everything else on this page is computed from applications that went
        out, and sending is a decision made with a deadline in the room. Walking
        away from a draft is private, which makes it the less contaminated
        signal about what this person actually wants.
      */}
      {nrg && nrg.rows.length > 1 && (
        <section className="card-panel wide">
          <div className="activity-head">
            <h3>What you started and didn't send</h3>
            <span className="updated">drafts idle over three weeks count as walked away from</span>
          </div>
          {nrg.headline ? (
            <p className="why-headline">{nrg.headline}</p>
          ) : (
            <p className="note">
              Not enough resolved drafts yet to read a pattern. This fills in once one
              kind of role has three you started and left.
            </p>
          )}
          <table className="md-table fam-table">
            <thead>
              <tr>
                <th>Kind of role</th>
                <th>Started</th>
                <th>Sent</th>
                <th>Walked away</th>
              </tr>
            </thead>
            <tbody>
              {nrg.rows.map((r) => (
                <tr key={r.family}>
                  <td>{r.label}</td>
                  <td>{r.started}</td>
                  <td>{r.sent}</td>
                  <td>
                    {r.abandoned} <em className="pct">{(r.abandonRate * 100).toFixed(0)}%</em>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="ins-grid">
        <section className="card-panel wide">
          <h3>Funnel</h3>
          {f.stages.map((s) => (
            <div className="funnel-row" key={s.label}>
              <span className="funnel-label">{s.label}</span>
              <span className="funnel-bar" style={{ inlineSize: `${(s.count / max) * 100}%` }} />
              <span className="funnel-count">
                {s.count}
                {s.label !== "Applied" && <em> {(s.rate * 100).toFixed(0)}%</em>}
              </span>
            </div>
          ))}

          {/*
            Timing folded in under the funnel rather than beside it.

            It was a panel of two numbers holding as much of the page as the
            funnel itself, and both numbers are about the same thing the funnel
            is about: what happens to an application after it goes out.
          */}
          <dl className="stats funnel-timing">
            <div>
              <dt>median days, applied to closed</dt>
              <dd>{f.medianDaysToClose ?? "—"}</dd>
            </div>
            <div>
              <dt>never heard back</dt>
              <dd>{f.presumedGhosted}</dd>
            </div>
          </dl>
          <p className="note">
            {ghostRate > 40
              ? `${ghostRate}% of what you send goes silent. That is normal and it is not about you, but it does mean volume is a poor strategy: the reply rate is set by the fit, not the count.`
              : `${ghostRate}% went silent, which is better than typical.`}
          </p>
        </section>

        {f.bySource.filter((s) => s.applied > 1 && s.source !== "unknown").length > 0 && (
          <section className="card-panel wide">
            <h3>Where applications come from</h3>
            <table className="md-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Applied</th>
                  <th>Reached interview</th>
                </tr>
              </thead>
              <tbody>
                {f.bySource
                  .filter((s) => s.applied > 1 && s.source !== "unknown")
                  .map((s) => (
                    <tr key={s.source}>
                      <td>{s.source}</td>
                      <td>{s.applied}</td>
                      <td>
                        {s.interviewed} <em className="pct">{(s.rate * 100).toFixed(0)}%</em>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="note">
              Small numbers. Worth noticing a channel that has never converted, not worth restructuring a
              search around.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
