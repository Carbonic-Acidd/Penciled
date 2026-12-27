export type ThemeChoice = 'light' | 'dark' | 'auto';
export type Theme = Exclude<ThemeChoice, 'auto'>;

export const DEVICE_DARK = '(prefers-color-scheme: dark)';

export function themeChoice(value: unknown): ThemeChoice {
  return value === 'dark' || value === 'auto' ? value : 'light';
}

export function resolveTheme(choice: ThemeChoice, deviceDark: boolean): Theme {
  if (choice !== 'auto') return choice;
  return deviceDark ? 'dark' : 'light';
}
