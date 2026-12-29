/** Qiaodoumayi-style announce: one short 先…再… before long work. */
export function announceAgentWork(first: string, then: string): string {
    const a = String(first || '').trim().replace(/[。.]$/, '');
    const b = String(then || '').trim().replace(/[。.]$/, '');
    if (!a || !b) return '';
    return `好的，先${a}，再${b}。`;
}

export function uniquifyAgentTaskKey(raw: string, used: Iterable<string>, fallbackIndex = 1): string {
    const taken = new Set([...used].map((item) => String(item || '').trim()).filter(Boolean));
    const base = String(raw || '').trim() || `deliverable-${fallbackIndex}`;
    if (!taken.has(base)) return base;
    let n = 2;
    let next = `${base}-${n}`;
    while (taken.has(next)) {
        n += 1;
        next = `${base}-${n}`;
    }
    return next;
}
