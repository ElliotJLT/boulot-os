import { useState } from "react";

/**
 * Boulot says.
 *
 * One line under the header, where the Progress strip used to be. The strip
 * measured you; this does not. A job search in a market nobody understands is
 * mostly waiting, and a board that only ever shows what is overdue becomes a
 * place you avoid. A marmot with an opinion is cheap and makes it somewhere you
 * can stand to open.
 *
 * None of these is a statistic and none of them is advice about a particular
 * application. Anything that could be mistaken for a fact about the person or
 * the market stays out: this is tone, and the numbers live on the Profile page.
 */
const LINES = [
  "Somewhere a bot is reading your CV. Write for the human who comes after it.",
  "Nobody has this figured out. The confident ones are guessing faster.",
  "Send fewer. Mean them.",
  "A rejection with a reason is a gift. Write it down before you get cross.",
  "The job title you want may not have existed two years ago. Apply anyway.",
  "You are allowed to close the laptop.",
  "Ghosted is a fact about their inbox.",
  "Everyone's LinkedIn says they are thriving. Everyone's group chat says otherwise.",
  "If the advert wants ten years in a three-year-old tool, they are guessing too.",
  "Marmots sleep through more than half the year and are doing fine.",
  "One true line about what you did beats a paragraph of adjectives.",
  "The machines are very good at sounding sure. So are you, on a good day.",
  "Today's task is one thing. Pick it, do it, stop.",
  "A no this week is cheaper than a no after three rounds.",
  "You do not have to become an AI person. You have to stay a useful one.",
  "It is fine to want the boring job with the good pension.",
  "The interviewer is also wondering what their job is next year.",
  "Prep out loud. It sounds different in your mouth than in your head.",
  "The stretch line on a suggestion is there to be argued with.",
  "Nothing on this board is a verdict on you.",
  "Have you eaten lunch? Asking as a marmot.",
  "Whistle if you see an eagle. Otherwise, carry on.",
  "Learning the new tool counts as work. Put it in the diary.",
  "Half of this is luck and timing. The other half is on this page.",
];

export function Says() {
  const [i, setI] = useState(() => Math.floor(Math.random() * LINES.length));
  return (
    <button className="says" onClick={() => setI((n) => (n + 1 + Math.floor(Math.random() * (LINES.length - 1))) % LINES.length)} title="Another one">
      <span>Boulot says</span>
      {LINES[i]}
    </button>
  );
}
