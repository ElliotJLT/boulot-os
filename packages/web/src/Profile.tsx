import { useState } from "react";
import { Career } from "./Career.js";
import { Archive } from "./Archive.js";
import { Insights } from "./Insights.js";
import { Positioning } from "./Positioning.js";

/**
 * You, and what your search has done.
 *
 * These three sat inside Settings, next to which API key is set and where the
 * vault lives, and they are not that kind of thing. Settings is plumbing you
 * touch twice; this is the record you are actually trying to improve, and
 * burying it two clicks deep behind a cog was a statement about its importance
 * that nobody meant to make.
 *
 * Same shape as Settings on purpose. A list on the left and a pane on the
 * right is not an idea, which is what makes it the right one here.
 */

/*
 * Four sections, and the first is the only one most visits need.
 *
 * This was two: one long page holding the funnel, the rejection themes, the
 * sources, the headlines and every bullet of the record, and the archive. The
 * long page was right about what belonged together and wrong about what a
 * person opens it for. Its own author said he never went there to see what had
 * worked, and it was the only place that said.
 *
 * So the conclusion comes first, on one screen, and the evidence is behind it:
 * the numbers it was drawn from, then the record the numbers are about. Nothing
 * was removed. It was put in the order someone reads rather than the order it
 * was computed.
 */
type Section = "position" | "numbers" | "record" | "archive";

const SECTIONS: Array<{ key: Section; label: string; hint: string }> = [
  { key: "position", label: "Positioning", hint: "How to pitch the next one" },
  { key: "numbers", label: "The numbers", hint: "Funnel, sources, why they said no" },
  { key: "record", label: "Your record", hint: "Everything you have done, line by line" },
  { key: "archive", label: "Archive", hint: "Applications that ended" },
];

export function Profile({
  who,
  archived,
  onClose,
  onChanged,
}: {
  who: string;
  archived: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [section, setSection] = useState<Section>("position");

  return (
    <div className="settings">
      <header className="bench-top">
        <button className="back" onClick={onClose} title="Back to the board" aria-label="Back to the board">
          ←
        </button>
        <h2>Profile</h2>
      </header>

      <div className="settings-body">
        <nav className="settings-nav">
          {SECTIONS.map((s) => (
            <button key={s.key} className={section === s.key ? "on" : ""} onClick={() => setSection(s.key)}>
              <b>{s.label}</b>
              <span>{s.key === "archive" && archived ? `${archived} filed` : s.hint}</span>
            </button>
          ))}
        </nav>

        <section className="settings-pane">
          {section === "position" && <Positioning who={who} />}
          {section === "numbers" && <Insights who={who} embedded />}
          {section === "record" && <Career who={who} embedded bare />}
          {section === "archive" && <Archive who={who} embedded onChanged={onChanged} />}
        </section>
      </div>
    </div>
  );
}
