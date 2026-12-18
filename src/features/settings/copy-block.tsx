import { useState } from 'react';

/** A secret value in a box with a Copy button that says "Copied" for a moment. */
export function CopyBlock({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy(button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard blocked: select the text so a long-press or Ctrl+C still works.
      getSelection()?.selectAllChildren(button.previousElementSibling!);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div className="copy-block">
      <span className="secret" translate="no" aria-label={label}>{value}</span>
      <button type="button" className={`btn small copy-button${copied ? ' copied' : ''}`} aria-label={label && !copied ? `Copy ${label.toLowerCase()}` : undefined} onClick={(e) => void copy(e.currentTarget)}>
        {copied && (
          <svg className="copy-tick" viewBox="0 0 24 24" aria-hidden>
            <path d="M5 13.5l4.2 4.3L20 5.5" pathLength={30} />
          </svg>
        )}
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}
