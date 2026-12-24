import { WRITTEN_DATE } from './format';

/** Text in which each date stays on one line. A browser may otherwise break a date after one of its hyphens. */
export function DatedText({ text }: { text: string }) {
  // Split at a pattern in brackets, a text gives its pieces in turn: what is between dates, a date, and so on.
  const pieces = text.split(WRITTEN_DATE);
  return (
    <>
      {pieces.map((piece, index) =>
        index % 2 === 0 ? (
          piece
        ) : (
          <span key={index} class="xer-date">
            {piece}
          </span>
        ),
      )}
    </>
  );
}
