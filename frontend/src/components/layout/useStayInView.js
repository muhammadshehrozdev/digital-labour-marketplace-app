// Every menu and popover stays inside the window. After it opens (and when the window
// or the header changes) the popover is measured; if it reaches past an edge it is moved back, so it keeps `margin`
// pixels from both window edges. The CSS also limits its width to calc(100vw - 16px). The `translate`
// property is used, so the opening animation (transform) is not disturbed.
import { useLayoutEffect } from 'react';

export function placeInView(el, margin = 8) {
  // With "reduce motion" base.css gives every element a tiny transition; the browser would then still measure the old,
  // corrected place here. So the popover itself has no transition (its opening animation is not one).
  el.style.transition = 'none';
  el.style.translate = '';
  const box = el.getBoundingClientRect();
  const width = document.documentElement.clientWidth || window.innerWidth;
  let dx = 0;
  if (box.right > width - margin) dx = width - margin - box.right;
  if (box.left + dx < margin) dx = margin - box.left;
  if (Math.abs(dx) >= 0.5) el.style.translate = `${Math.round(dx)}px 0`;
  return dx;
}

export function useStayInView(ref, open, margin = 8) {
  useLayoutEffect(() => {
    if (!open || !ref.current) return undefined;
    const place = () => ref.current && placeInView(ref.current, margin);
    place();
    window.addEventListener('resize', place);
    // The header can change under an open menu: the Urdu font or a new count arrives, and headerFit.js picks another
    // layout. The button then moves and the menu with it, so the sizes that decide the place of the button are watched.
    const row = ref.current.closest('[data-header-row]');
    const sizes = row && typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    if (sizes) [row, ...row.querySelectorAll(':scope > *, :scope > * > *')].forEach((el) => sizes.observe(el));
    return () => {
      window.removeEventListener('resize', place);
      sizes?.disconnect();
    };
  }, [ref, open, margin]);
}
