import type { Connection } from '../types';

let extras: Connection[] = [];

export function clearGenerationConnectionExtras(): void {
    extras = [];
}

/** 并发拆窗后立刻 generate 时，React connections 还没跟上，先挂到这次读取路径 */
export function addGenerationConnectionExtras(conns: Connection[]): void {
    if (conns.length === 0) return;
    const seen = new Set(extras.map((c) => c.id));
    extras = extras.concat(conns.filter((c) => c.id && !seen.has(c.id) && (seen.add(c.id), true)));
}

export function mergeGenerationConnections(base: Connection[]): Connection[] {
    if (extras.length === 0) return base;
    const seen = new Set(base.map((c) => c.id));
    const extra = extras.filter((c) => !seen.has(c.id));
    return extra.length === 0 ? base : [...base, ...extra];
}
