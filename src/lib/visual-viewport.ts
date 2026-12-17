/**
 * While on, keeps --vv-top and --vv-h on <html> equal to the part of the screen the keyboard leaves visible, and sets
 * data-keyboard while a keyboard is up. iPhone Safari never shrinks the page for its keyboard, so a sheet sized from
 * these sits right on top of it. Returns the off switch.
 */
export function trackVisualViewport(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  const update = () => {
    root.style.setProperty('--vv-top', `${vv.offsetTop}px`);
    root.style.setProperty('--vv-h', `${vv.height}px`);
    root.toggleAttribute('data-keyboard', window.innerHeight - vv.height > 120);
  };
  update();
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
    root.style.removeProperty('--vv-top');
    root.style.removeProperty('--vv-h');
    root.removeAttribute('data-keyboard');
  };
}
