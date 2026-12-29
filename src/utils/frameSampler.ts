/**
 * 开发态帧率采样：控制台调用 `await __frameSample({ ms: 5000 })`，期间手动平移/缩放/拉线；
 * 或 `await __frameSample({ ms: 4000, drive: 'zoom' })` 让脚本在画布中心来回滚轮缩放。
 * 只在调用期间跑 rAF 与 longtask 观察，结束即拆，不常驻。
 */
import { getDisplayFrameInterval } from './displayRefreshRate';

export type FrameSampleReport = {
    durationMs: number;
    frames: number;
    avgFps: number;
    /** 采样前的刷新间隔基准；不能用掉帧后的中位数充当显示器刷新间隔。 */
    refreshMs: number;
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
    framesOver50Ms: number;
    /** 帧间隔超过 1.5 倍刷新间隔的次数 */
    droppedFrames: number;
    longTasks: number;
    longTaskTotalMs: number;
};

/** 长动画帧（LoAF）里的脚本归因，按累计耗时排序 */
export type FrameScriptHotspot = {
    source: string;
    count: number;
    totalMs: number;
    maxMs: number;
};

type LoafScript = {
    duration: number;
    invoker?: string;
    sourceURL?: string;
    sourceFunctionName?: string;
    sourceCharPosition?: number;
};

type LoafEntry = {
    startTime: number;
    duration: number;
    renderStart?: number;
    styleAndLayoutStart?: number;
    scripts?: LoafScript[];
};

/** 单个长动画帧按阶段拆开：脚本 / rAF+观察者回调 / 样式与布局 */
export type LoafFrame = {
    at: number;
    durationMs: number;
    scriptMs: number;
    preLayoutMs: number;
    styleLayoutMs: number;
    classes: string;
};

export function splitLoafEntry(e: LoafEntry, classes = ''): LoafFrame {
    const end = e.startTime + e.duration;
    const scriptMs = (e.scripts ?? []).reduce((s, x) => s + x.duration, 0);
    const styleLayoutMs = e.styleAndLayoutStart ? Math.max(0, end - e.styleAndLayoutStart) : 0;
    const preLayoutMs = e.renderStart && e.styleAndLayoutStart ? Math.max(0, e.styleAndLayoutStart - e.renderStart) : 0;
    return {
        at: Math.round(e.startTime),
        durationMs: Math.round(e.duration),
        scriptMs: Math.round(scriptMs),
        preLayoutMs: Math.round(preLayoutMs),
        styleLayoutMs: Math.round(styleLayoutMs),
        classes,
    };
}

export function summarizeLoafScripts(scripts: LoafScript[], limit = 10): FrameScriptHotspot[] {
    const byKey = new Map<string, FrameScriptHotspot>();
    for (const s of scripts) {
        const file = (s.sourceURL ?? '').split('?')[0].split('/').slice(-2).join('/');
        const fn = s.sourceFunctionName || '(anonymous)';
        const key = `${s.invoker ?? ''} | ${fn} @ ${file}:${s.sourceCharPosition ?? -1}`;
        const hit = byKey.get(key) ?? { source: key, count: 0, totalMs: 0, maxMs: 0 };
        hit.count += 1;
        hit.totalMs += s.duration;
        hit.maxMs = Math.max(hit.maxMs, s.duration);
        byKey.set(key, hit);
    }
    return [...byKey.values()]
        .sort((a, b) => b.totalMs - a.totalMs)
        .slice(0, limit)
        .map(h => ({ ...h, totalMs: Math.round(h.totalMs), maxMs: Math.round(h.maxMs) }));
}

export function summarizeFrameDeltas(deltas: number[], durationMs: number, longTaskDurations: number[] = [], baselineIntervalMs = 1000 / 60): FrameSampleReport {
    const sorted = [...deltas].sort((a, b) => a - b);
    const pick = (q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0);
    const refreshMs = baselineIntervalMs;
    const round = (v: number) => Math.round(v * 10) / 10;
    return {
        durationMs: Math.round(durationMs),
        frames: deltas.length,
        avgFps: durationMs > 0 ? round((deltas.length * 1000) / durationMs) : 0,
        refreshMs: round(refreshMs),
        p50Ms: round(pick(0.5)),
        p95Ms: round(pick(0.95)),
        maxMs: round(sorted[sorted.length - 1] ?? 0),
        framesOver50Ms: deltas.filter(d => d > 50).length,
        droppedFrames: refreshMs > 0 ? deltas.filter(d => d > refreshMs * 1.5).length : 0,
        longTasks: longTaskDurations.length,
        longTaskTotalMs: Math.round(longTaskDurations.reduce((s, d) => s + d, 0)),
    };
}

function driveZoom(target: HTMLElement, elapsed: number) {
    const rect = target.getBoundingClientRect();
    // 每 600ms 换一次方向，模拟来回缩放
    const deltaY = Math.floor(elapsed / 600) % 2 === 0 ? 60 : -60;
    target.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, ctrlKey: true, deltaY,
        clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
    }));
}

export function sampleFrames(options: { ms?: number; drive?: 'zoom' } = {}): Promise<FrameSampleReport> {
    const ms = options.ms ?? 5000;
    const baselineIntervalMs = getDisplayFrameInterval();
    const target = document.getElementById('canvas-bg');
    const longTasks: number[] = [];
    let observer: PerformanceObserver | null = null;
    try {
        observer = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) longTasks.push(entry.duration);
        });
        observer.observe({ type: 'longtask', buffered: false });
    } catch {
        observer = null;
    }
    // 记录 #canvas-bg class 与 .canvas-world[data-gesture-lite] 的切换时间，长帧按结束时刻对上最近一次切换
    const classLog: Array<{ at: number; change: string }> = [];
    const world = document.querySelector('.canvas-world');
    let lastClasses = new Set(target?.classList ?? []);
    const mutationObserver = new MutationObserver(records => {
        const at = performance.now();
        for (const r of records) {
            if (r.target === target && r.attributeName === 'class') {
                const next = new Set(target!.classList);
                const added = [...next].filter(c => !lastClasses.has(c));
                const removed = [...lastClasses].filter(c => !next.has(c));
                lastClasses = next;
                if (added.length || removed.length) {
                    classLog.push({ at, change: [...added.map(c => `+${c}`), ...removed.map(c => `-${c}`)].join(' ') });
                }
            } else if (r.attributeName === 'data-gesture-lite') {
                classLog.push({ at, change: (r.target as Element).hasAttribute('data-gesture-lite') ? '+gesture-lite' : '-gesture-lite' });
            }
        }
    });
    if (target) mutationObserver.observe(target, { attributes: true, attributeFilter: ['class'] });
    if (world) mutationObserver.observe(world, { attributes: true, attributeFilter: ['data-gesture-lite'] });
    const classesAt = (frameEnd: number) => classLog
        .filter(c => c.at <= frameEnd + 4 && c.at >= frameEnd - 120)
        .map(c => c.change)
        .join(' ');
    // 长动画帧（WebView2/Chromium 123+）：能指出是哪个函数、哪个文件拖长了这一帧
    const loafScripts: LoafScript[] = [];
    const loafFrames: LoafFrame[] = [];
    let loafObserver: PerformanceObserver | null = null;
    try {
        loafObserver = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                const e = entry as unknown as LoafEntry;
                const scripts = e.scripts ?? [];
                for (const s of scripts) if (s.duration >= 5) loafScripts.push(s);
                if (e.duration >= 30) loafFrames.push(splitLoafEntry(e, classesAt(e.startTime + e.duration)));
            }
        });
        loafObserver.observe({ type: 'long-animation-frame', buffered: false });
    } catch {
        loafObserver = null;
    }
    return new Promise(resolve => {
        const deltas: number[] = [];
        let start = 0, last = 0;
        const tick = (now: number) => {
            if (!start) { start = last = now; requestAnimationFrame(tick); return; }
            deltas.push(now - last);
            last = now;
            if (options.drive === 'zoom' && target) driveZoom(target, now - start);
            if (now - start < ms) { requestAnimationFrame(tick); return; }
            observer?.disconnect();
            loafObserver?.disconnect();
            mutationObserver.disconnect();
            const report = summarizeFrameDeltas(deltas, now - start, longTasks, baselineIntervalMs);
            console.table(report);
            if (loafObserver) {
                const hotspots = summarizeLoafScripts(loafScripts);
                console.log('[frameSample] 拖长帧的脚本（按累计耗时）');
                console.table(hotspots);
                (window as unknown as { __frameHotspots: FrameScriptHotspot[] }).__frameHotspots = hotspots;
                const rel = (f: LoafFrame) => ({ ...f, at: Math.round(f.at - start) });
                console.log('[frameSample] ≥30ms 的长帧（script=脚本，preLayout=rAF/观察者回调，styleLayout=样式重算+布局，classes=前 120ms 内的 class 切换）');
                console.table(loafFrames.map(rel));
                (window as unknown as { __frameLongFrames: LoafFrame[] }).__frameLongFrames = loafFrames.map(rel);
            } else {
                console.log('[frameSample] 当前 WebView 不支持 long-animation-frame，无法归因');
            }
            resolve(report);
        };
        requestAnimationFrame(tick);
    });
}

if (typeof window !== 'undefined') {
    (window as unknown as { __frameSample: typeof sampleFrames }).__frameSample = sampleFrames;
}
