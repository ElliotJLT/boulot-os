import { useEffect, useRef, useState } from "react";
import { ago } from "./dates.js";

interface Suggestion {
  id: string;
  company: string;
  role: string;
  location: string;
  url: string;
  published: string;
  pay: string;
  why?: string;
  stretch?: string;
  lane?: string;
}

interface Tray {
  on: boolean;
  suggestions: Suggestion[];
  unjudged: number;
  answered: number;
  /** How many of those answers were a yes. */
  yes: number;
  taste: string;
  /** Companies nothing is ever suggested from. */
  held: string[];
  lastSweep: string | null;
}

/**
 * Why not, asked two ways at once.
 *
 * A bare "no" teaches the next search nothing: it cannot tell a role that was
 * wrong from a company that was wrong from a salary that was wrong. The taps
 * are there because they cost nothing and cover most of it. The text box is
 * there because the reason that actually shapes the next batch is usually one
 * the taps cannot say: "I've done customer success, never again", "anything
 * Harvey, no". Neither is required. Saving with nothing chosen is still a no.
 */
const REASONS = ["Kind of work", "Too senior", "Too junior", "Pay", "Location or office days", "Company"];

/** How many to list at once. The rest wait their turn rather than lengthen the column. */
const AT_ONCE = 5;

/**
 * Suggested roles: the first column, and visibly not like the others.
 *
 * It started as a band of three wide cards across the top of the board, each
 * showing everything. That put the least certain thing on the page in the most
 * prominent place and pushed the real work below the fold. As a column it takes
 * the room one column takes, a suggestion is two lines until you ask for more,
 * and reading left to right is the order a role actually travels: suggested,
 * prep, applied, interviewing.
 *
 * It is still not a stage. Nothing here counts in the funnel, the cards have a
 * dashed edge, and you cannot drag one out: the only way from here to Prep is
 * to say yes, because a suggestion nobody has answered is a question, not a
 * lead. The one time unanswered roles were filed as cards they sat in Prep for
 * months and had to be cleared out by hand.
 *
 * Click one and it opens where it is: why you, where it is a stretch, the
 * facts, and two answers. No asks why with one tap, and the reason is what the
 * next search learns from.
 */
export function Suggested({
  who,
  searching,
  reload,
  onChanged,
}: {
  who: string;
  /** A search is running for this person right now. */
  searching: boolean;
  reload: number;
  onChanged: () => void;
}) {
  const [tray, setTray] = useState<Tray | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [why, setWhy] = useState("");
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [holding, setHolding] = useState<string | null>(null);

  const load = () =>
    fetch(`/api/${who}/suggestions`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setTray)
      .catch(() => setTray(null));

  useEffect(() => {
    setTray(null);
    setOpen(null);
    setDeclining(false);
    setEditing(null);
    setHolding(null);
    setNote(null);
    void load();
  }, [who]);

  // A search finishing, or anything else that changes the board, may have added some.
  useEffect(() => {
    void load();
  }, [reload, searching]);

  /*
   * Escape steps back, from anywhere on the page.
   *
   * A handler on the panel only hears keys while focus is inside it, and going
   * back from the reasons removes the text box that held focus, so a second
   * Escape went nowhere and the panel stayed open.
   */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (declining) closeNo();
      else setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, declining]);

  if (!tray || !tray.on) return null;

  const toggle = (id: string) => {
    closeNo();
    setOpen((o) => (o === id ? null : id));
  };

  const openNo = () => {
    setPicked([]);
    setWhy("");
    setDeclining(true);
    setTimeout(() => box.current?.focus(), 0);
  };
  const closeNo = () => {
    setDeclining(false);
    setPicked([]);
    setWhy("");
  };

  const answer = async (s: Suggestion, status: "yes" | "no", reason?: string, note?: string) => {
    // Gone at once: waiting on a round trip to remove a card you just dismissed feels broken.
    setTray((t) =>
      t
        ? { ...t, suggestions: t.suggestions.filter((x) => x.id !== s.id), answered: t.answered + 1, yes: t.yes + (status === "yes" ? 1 : 0) }
        : t,
    );
    setOpen(null);
    closeNo();
    const r = await fetch(`/api/${who}/suggestions/${s.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, ...(reason ? { reason } : {}), ...(note?.trim() ? { note: note.trim() } : {}) }),
    })
      .then((x) => x.json())
      .catch(() => null);
    if (status === "yes") {
      setNote(
        r?.refused
          ? `Saved your yes to ${s.company}. ${r.refused} Paste the link into New application when one finishes.`
          : `Setting up ${s.company}. It will appear in Prep.`,
      );
      onChanged();
    } else {
      setNote(null);
    }
  };

  const search = async () => {
    setNote(null);
    const r = await fetch(`/api/${who}/scout/run`, { method: "POST" });
    if (!r.ok) setNote((await r.json().catch(() => null))?.error ?? "Could not start a search.");
    onChanged();
  };

  const saveTaste = async () => {
    if (editing === null) return;
    const r = await fetch(`/api/${who}/scout/taste`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: editing }),
    })
      .then((x) => x.json())
      .catch(() => null);
    if (r) setTray((t) => (t ? { ...t, taste: r.taste } : t));
    setEditing(null);
  };

  const saveHeld = async () => {
    if (holding === null) return;
    const companies = holding.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
    const r = await fetch(`/api/${who}/scout/hold`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companies }),
    })
      .then((x) => x.json())
      .catch(() => null);
    if (r) setTray((t) => (t ? { ...t, held: r.held } : t));
    setHolding(null);
  };

  const shown = tray.suggestions.slice(0, AT_ONCE);
  const current = open ? (tray.suggestions.find((x) => x.id === open) ?? null) : null;
  const more = tray.suggestions.length - shown.length;
  const looked = tray.lastSweep ? `Looked ${ago(tray.lastSweep)?.label ?? tray.lastSweep}` : "Not looked yet";

  return (
    <section className="column column-suggested" aria-label="Suggested roles">
      <header>
        <h2>Suggested</h2>
        <span className="count">{tray.suggestions.length}</span>
      </header>

      {shown.map((s) => (
        <article className={`card sugg${open === s.id ? " sugg-open" : ""}`} key={s.id}>
          <button className="sugg-head" onClick={() => toggle(s.id)} aria-haspopup="dialog">
            <h3>{s.company}</h3>
            <p className="role">{s.role}</p>
          </button>
        </article>
      ))}

      {!shown.length && <p className="col-empty">{searching ? "Looking…" : "Nothing waiting"}</p>}
      {more > 0 && <p className="sugg-more">{more} more after these</p>}
      {note && <p className="sugg-note">{note}</p>}

      <p className="sugg-foot">
        {searching ? (
          <span className="looking">
            <i /> Looking for roles
          </span>
        ) : (
          <>
            {looked} ·{" "}
            <button className="linkish" onClick={search}>
              Search now
            </button>
          </>
        )}
      </p>

      {/*
        What it thinks you want, in words you can change.

        The search learns from the answers, and a thing that learns about you
        without showing its working is a thing you stop trusting the first time
        it is wrong. So the working is here, short, and editable: what the
        person writes outranks what the model inferred.
      */}
      {(tray.taste || tray.answered > 0) && (
        <div className="taste">
          {editing === null ? (
            <>
              <span>
                {tray.taste
                  ? `What you've told it: ${tray.taste.replace(/\s*\n\s*/g, " ")}`
                  : "It will sum up what your answers show after the next search."}
              </span>
              <button className="linkish" onClick={() => setEditing(tray.taste)}>
                Correct this
              </button>
            </>
          ) : (
            <>
              <textarea
                value={editing}
                rows={4}
                onChange={(e) => setEditing(e.target.value)}
                placeholder="Government and enablement work. No more than three days in the office."
                aria-label="What you want the search to know"
              />
              <div className="answers">
                <button className="ghost" onClick={() => void saveTaste()}>
                  Save
                </button>
                <button className="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {/*
        The companies it will not suggest from, beside the summary.

        A no about a company is the answer a title filter cannot hold, so it
        is kept as a list. It is shown for the same reason the summary is: a
        role that never appears is invisible, and the person has to be able
        to see why and undo it. Empty and unanswered, it stays out of the way.
      */}
      {(tray.held.length > 0 || tray.answered > 0) && (
        <div className="taste">
          {holding === null ? (
            <>
              <span>{tray.held.length ? `Held back: ${tray.held.join(", ")}` : "No company is held back."}</span>
              <button className="linkish" onClick={() => setHolding(tray.held.join(", "))}>
                {tray.held.length ? "Change" : "Hold one back"}
              </button>
            </>
          ) : (
            <>
              <textarea
                value={holding}
                rows={2}
                onChange={(e) => setHolding(e.target.value)}
                placeholder="Company names, separated by commas"
                aria-label="Companies never to suggest"
              />
              <div className="answers">
                <button className="ghost" onClick={() => void saveHeld()}>
                  Save
                </button>
                <button className="ghost" onClick={() => setHolding(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {/*
        The one number that says whether this is working: of the roles it
        showed and the person answered, how many they wanted.
      */}
      {tray.answered > 0 && (
        <p className="sugg-rate" title="Of the suggestions you answered, how many you said yes to">
          {tray.yes} yes of {tray.answered} answered
        </p>
      )}
      {/*
        The overview, in front of the board.

        It opened inside the card first, and a card in a quarter-width column
        is no place to read two lines of reasoning and then write a third. So
        the card stays two lines and a click opens one panel, wide enough to
        read and type in, over a dimmed board so it is clear what is being
        answered. Not for me opens its reasons in the same panel rather than a
        second one on top. Escape or a click outside closes it and records
        nothing.
      */}
      {current && (
        <>
          <div className="sugg-scrim" onClick={() => setOpen(null)} aria-hidden />
          <div
            className="sugg-panel"
            role="dialog"
            aria-modal="true"
            aria-label={`${current.company}, ${current.role}`}
            onKeyDown={(e) => {
              if (declining && e.key === "Enter" && (e.metaKey || e.ctrlKey)) void answer(current, "no", picked.join(", "), why);
            }}
          >
            <button className="sugg-close" onClick={() => setOpen(null)} aria-label="Close">×</button>
            <p className="sugg-kicker">{current.lane ?? "Suggested"}</p>
            <h3>{current.company}</h3>
            <p className="sugg-role">{current.role}</p>

            <div className="sugg-two">
              {current.why && (
                <div>
                  <b>Why you</b>
                  <p>{current.why}</p>
                </div>
              )}
              {current.stretch && (
                <div>
                  <b>The stretch</b>
                  <p>{current.stretch}</p>
                </div>
              )}
            </div>

            <p className="sugg-facts">
              {[current.location, current.published ? `posted ${ago(current.published)?.label ?? current.published}` : "", current.pay || "pay not stated"]
                .filter(Boolean)
                .join(" · ")}{" "}
              ·{" "}
              <a href={current.url} target="_blank" rel="noreferrer">
                Read the posting
              </a>
            </p>

            {declining ? (
              <div className="sugg-no">
                <b>Why not?</b>
                <div className="no-chips">
                  {REASONS.map((r) => {
                    const on = picked.includes(r);
                    return (
                      <button
                        key={r}
                        className={on ? "chip on" : "chip"}
                        aria-pressed={on}
                        onClick={() => setPicked((p) => (on ? p.filter((x) => x !== r) : [...p, r]))}
                      >
                        {r}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  ref={box}
                  value={why}
                  rows={3}
                  onChange={(e) => setWhy(e.target.value)}
                  placeholder="In your words, if you like. This is what the next search learns from most."
                  aria-label="Why not, in your own words"
                />
                <div className="sugg-actions">
                  <button className="ghost" onClick={closeNo}>
                    Back
                  </button>
                  <button className="primary" onClick={() => void answer(current, "no", picked.join(", "), why)}>
                    Not for me
                  </button>
                </div>
              </div>
            ) : (
              <div className="sugg-actions">
                <button className="ghost" onClick={openNo}>
                  Not for me
                </button>
                <button className="primary" onClick={() => void answer(current, "yes")}>
                  Set it up
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
