import { TOOLS, type Tool } from './use-formatting';

const DRAWN: Record<Tool['name'], string> = {
  bold: 'M7.6 4.6c.3 4.9-.1 9.8.2 14.7M7.6 4.8c3-.4 7.6-.6 8 3 .3 3.1-3.9 3.8-7.8 3.9 4.3-.3 9-.1 9 3.7 0 4-5 4.2-9 3.9',
  italic: 'M10.5 4.8h6.8M6.7 19.2h6.8M14 4.8c-1.3 4.9-2.7 9.5-4.1 14.4',
  underline: 'M7 4.2c-.2 3-.4 5.4 0 7.6.5 2.7 2.4 4.1 5 4.1s4.5-1.4 5-4.1c.4-2.2.2-4.6 0-7.6M5.2 20.3c4.5-.7 9.1.4 13.6-.2',
  strike: 'M16.9 7.6C16 5.4 14.2 4.5 12 4.5c-2.7 0-4.7 1.4-4.7 3.6 0 1.5 1 2.6 2.7 3.3M14.7 13.3c1.5.7 2.4 1.7 2.4 3.2 0 2.2-2 3.5-4.9 3.5-2.7 0-4.7-1.1-5.5-3.4M4 12.3c5.3-.7 10.7.4 16-.2',
  highlight: 'M9.3 13.7l6.9-8.9c.5-.6 1.3-.7 1.9-.2l1.5 1.2c.6.5.7 1.3.2 1.9l-7 8.8zM9.3 13.7l-1.2 3.5 1.9 1.4 2.8-2.1M4 20.6c5.3-.6 10.7.4 16-.1',
  bullet: 'M10 6.2c3.3-.2 6.7.1 10 0M10 12.2c3.3.2 6.7-.2 10 0M10 18c3.3-.1 6.7.2 10 0M4.9 6.2h.01M4.9 12.2h.01M4.9 18h.01',
  number: 'M11 6.2c3 -.2 6 .1 9 0M11 12.2c3 .2 6-.2 9 0M11 18c3-.1 6 .2 9 0M4 5.2l1.7-1.2v5.4M3.8 14.3c.3-1.2 2.7-1.3 2.7.2 0 1.3-1.9 2.2-2.8 4h3.1',
  check: 'M4.2 5c4.9-.4 7.9-.1 11.3-.2M4.2 5c.2 4.9-.3 9.3.1 14.3 4.9-.3 9.3.2 14.3-.1.3-2.7 0-4.8.1-7.2M8.4 11.3l3.3 3.9C14 10.6 16.8 6.8 20.6 3.8',
};

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const keys = ({ key, shift }: (typeof TOOLS)[number]) => `${isMac ? (shift ? '⇧⌘' : '⌘') : shift ? 'Ctrl+Shift+' : 'Ctrl+'}${key.toUpperCase()}`;

export function FormatBar({ id, readOnly, isOn, onUse }: { id: string; readOnly: boolean; isOn: (tool: Tool) => boolean; onUse: (tool: Tool) => void }) {
  return (
    <div className="format-bar" id={id} role="group" aria-label="Formatting" data-keeps-keys onMouseDown={(e) => e.preventDefault()}>
      {TOOLS.map((tool) => (
        <button key={tool.name} type="button" className="format-tool" data-tool={tool.name} aria-label={tool.label} title={`${tool.label} (${keys(tool)})`} aria-pressed={isOn(tool)} aria-disabled={readOnly} onClick={readOnly ? undefined : () => onUse(tool)}>
          <span><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d={DRAWN[tool.name]} /></svg></span>
        </button>
      ))}
    </div>
  );
}
