let active = true;
const listeners = new Set();
export const atelierActive = () => active;
export const subscribeAtelierActivity = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export function setAtelierActive(next) {
  if (active === next) return;
  active = next;
  for (const listener of listeners) listener();
}
