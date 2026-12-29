let text = '';
const listeners = new Set();

export function setHostStatus(value = '') {
  text = String(value || '');
  for (const listener of listeners) listener(text);
}

export function getHostStatus() {
  return text;
}

export function subscribeHostStatus(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
