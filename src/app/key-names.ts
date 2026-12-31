const NAMES: Record<string, { drawn: string; spoken: string }> = {
  ArrowLeft: { drawn: '←', spoken: 'left arrow' },
  ArrowRight: { drawn: '→', spoken: 'right arrow' },
  Control: { drawn: 'Ctrl', spoken: 'Control' },
  Meta: { drawn: '⌘', spoken: 'Command' },
  '/': { drawn: '/', spoken: 'slash' },
  '?': { drawn: '?', spoken: 'question mark' },
};

const name = (shortcut: string, how: 'drawn' | 'spoken') => shortcut.split('+').map((key) => NAMES[key]?.[how] ?? key).join(' ');

export const drawnKey = (shortcut: string) => name(shortcut, 'drawn');
export const spokenKey = (shortcut: string) => name(shortcut, 'spoken');
