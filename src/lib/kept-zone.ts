const KEY = 'penciled.kept-zone';

export const keptZone = () => localStorage.getItem(KEY);
export const keepZone = (question: string) => localStorage.setItem(KEY, question);
export const forgetKeptZone = () => localStorage.removeItem(KEY);
