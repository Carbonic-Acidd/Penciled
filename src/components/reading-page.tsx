/** Busy state for reading a document: a small page whose lines get highlighted in turn. Decorative; say what's
 * happening in text beside it. */
export function ReadingPage() {
  return (
    <span className="reading-page" aria-hidden>
      <i /><i /><i /><i /><i /><i />
    </span>
  );
}
