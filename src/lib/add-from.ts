export type AddFrom = { text: string; from: () => Element | null; settled: (added: boolean) => void };

const ADD_FROM = 'penciled:add-from';

export const addFrom = (detail: AddFrom) => window.dispatchEvent(new CustomEvent(ADD_FROM, { detail }));

export function onAddFrom(add: (from: AddFrom) => void) {
  const heard = (e: Event) => add((e as CustomEvent<AddFrom>).detail);
  window.addEventListener(ADD_FROM, heard);
  return () => window.removeEventListener(ADD_FROM, heard);
}
