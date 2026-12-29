import { button, choice, color, group, range, seed, toggle } from './fields';
import { arc, fmt, polar, rad, rngFrom, TAU } from './math';
import type { PatternEnvironment, PatternGenerator, PatternState, Point } from './types';

const square = { width: 2000, height: 2000 };
type Fan = { id: string; a0: number; a1: number | null; link: number; outer: number };

function removed(s: PatternState): Set<string> {
    if (!(s.__hidden instanceof Set)) s.__hidden = new Set(s.__hidden || []);
    return s.__hidden;
}
function reach(s: PatternState, e: PatternEnvironment, link: number) {
    if (s.randLen) {
        const lo = Math.min(s.randLenMin, s.randLenMax), hi = Math.max(s.randLenMin, s.randLenMax);
        return Math.max(Number(s.innerRadius) + 1, lo + (hi - lo) * rngFrom(`ray-length:${s.seed}:${link}`)());
    }
    return s.fillCanvas ? Math.hypot(e.width, e.height) * 10 : s.outerRadius;
}
function fan(s: PatternState, e: PatternEnvironment): Fan[] {
    const count = Math.max(1, Math.round(s.count));
    const gap = rad(Math.max(0, s.gapArc));
    const gone = removed(s);
    const list: Fan[] = [];
    const push = (index: number, a0: number, a1: number | null, link: number) => {
        const id = `${s.mode}:${index}`;
        if (!gone.has(id)) list.push({ id, a0, a1, link, outer: reach(s, e, link) });
    };
    if (s.mode === 'arc') {
        const step = TAU / count, span = Math.max(0, step - gap);
        for (let i = 0; i < count; i++) { const a0 = -Math.PI / 2 + i * step; push(i, a0, a0 + span, i); }
        return list;
    }
    if (s.mode === 'random') {
        const lo = rad(Math.min(s.randMin, s.randMax)), hi = rad(Math.max(s.randMin, s.randMax));
        const random = rngFrom(`ray-fan:${s.seed}`);
        if (s.symmetry === 'none') {
            let cursor = -Math.PI / 2, guard = 0, index = 0;
            const stop = cursor + TAU - gap;
            while (cursor < stop && guard++ < 2000) {
                const width = Math.min(lo + (hi - lo) * random(), stop - cursor);
                if (width > 0) { push(index, cursor, cursor + width, index); index += 1; }
                cursor += width + gap;
            }
            return list;
        }
        const lateral = s.symmetry === 'lr';
        const mirror = lateral ? (angle: number) => Math.PI - angle : (angle: number) => -angle;
        let cursor = (lateral ? -Math.PI / 2 : Math.PI) + gap / 2, guard = 0, index = 0;
        const stop = cursor + Math.PI - gap;
        while (cursor < stop && guard++ < 2000) {
            const width = Math.min(lo + (hi - lo) * random(), stop - cursor);
            if (width > 0) {
                push(index, cursor, cursor + width, index);
                push(index + 1, mirror(cursor + width), mirror(cursor), index);
                index += 2;
            }
            cursor += width + gap;
        }
        return list;
    }
    for (let i = 0; i < count; i++) push(i, -Math.PI / 2 + (i * TAU) / count, null, i);
    return list;
}
function arcTail(x: number, y: number, radius: number, start: number, sweep: number) {
    const path = arc(x, y, radius, start, sweep);
    const mark = path.indexOf('A');
    return mark < 0 ? '' : path.slice(mark);
}
function wedge(cx: number, cy: number, a0: number, a1: number, inner: number, outer: number, startCap: string, endCap: string) {
    const sweep = a1 - a0;
    if (!(sweep > 1e-4) || !(outer > 0)) return '';
    const half = sweep / 2, mid = (a0 + a1) / 2, smooth = sweep < Math.PI;
    const roundEnd = endCap === 'round' && smooth, roundStart = startCap === 'round' && smooth && inner > 0;
    const rim = roundEnd ? outer * Math.cos(half) : outer;
    const hub = roundStart ? inner * Math.cos(half) : inner;
    const at = (radius: number, angle: number) => polar(cx, cy, radius, angle);
    let path = `M${fmt(at(rim, a0).x)} ${fmt(at(rim, a0).y)}`;
    if (roundEnd) {
        const center = at(outer, mid);
        path += arcTail(center.x, center.y, outer * Math.sin(half), mid - (Math.PI / 2 + half), Math.PI + sweep);
    } else path += arcTail(cx, cy, outer, a0, sweep);
    path += `L${fmt(at(Math.max(0, hub), a1).x)} ${fmt(at(Math.max(0, hub), a1).y)}`;
    if (inner > 0) {
        if (roundStart) {
            const center = at(inner, mid);
            path += arcTail(center.x, center.y, inner * Math.sin(half), mid + (Math.PI / 2 + half), Math.PI - sweep);
        } else path += arcTail(cx, cy, inner, a1, -sweep);
    } else path += `L${fmt(cx)} ${fmt(cy)}`;
    return path + 'Z';
}
function blade(cx: number, cy: number, angle: number, inner: number, outer: number, tipOutside: boolean, width: number) {
    const base = tipOutside ? inner : outer, tip = tipOutside ? outer : inner, half = width / 2;
    const dir = { x: Math.cos(angle), y: Math.sin(angle) }, side = { x: -dir.y, y: dir.x };
    const a = { x: cx + base * dir.x - half * side.x, y: cy + base * dir.y - half * side.y };
    const b = { x: cx + base * dir.x + half * side.x, y: cy + base * dir.y + half * side.y };
    const c = { x: cx + tip * dir.x, y: cy + tip * dir.y };
    return `M${fmt(a.x)} ${fmt(a.y)}L${fmt(b.x)} ${fmt(b.y)}L${fmt(c.x)} ${fmt(c.y)}Z`;
}
function editRay(s: PatternState, e: PatternEnvironment, p: Point, moving: boolean) {
    const rays = fan({ ...s, __hidden: new Set() }, e);
    const angle = Math.atan2(p.y - e.cy, p.x - e.cx), distance = Math.hypot(p.x - e.cx, p.y - e.cy);
    let best: Fan | undefined, score = Infinity;
    for (const ray of rays) {
        const mid = ray.a1 == null ? ray.a0 : (Math.min(ray.a0, ray.a1) + Math.max(ray.a0, ray.a1)) / 2;
        const delta = Math.atan2(Math.sin(angle - mid), Math.cos(angle - mid));
        const half = ray.a1 == null ? Math.max(.03, Math.atan2(s.lineWidth, Math.max(distance, 1))) : Math.abs(ray.a1 - ray.a0) / 2 + .02;
        if (Math.abs(delta) > half || distance < s.innerRadius - 6 || distance > ray.outer + 8) continue;
        if (Math.abs(delta) < score) { score = Math.abs(delta); best = ray; }
    }
    if (!best || moving && s.__lastEdited === best.id) return false;
    s.__lastEdited = best.id;
    const gone = removed(s);
    if (e.mode === 'paint') { if (!gone.has(best.id)) return false; gone.delete(best.id); return true; }
    if (e.mode === 'erase') { if (gone.has(best.id)) return false; gone.add(best.id); return true; }
    if (gone.has(best.id)) gone.delete(best.id); else gone.add(best.id);
    return true;
}

export const rays: PatternGenerator = {
    meta: { id: 'rays', label: '射线', designSize: square, background: '#14181c' },
    modes: [['select', '点选隐藏'], ['erase', '连续隐藏'], ['paint', '恢复']],
    groups: [
        group('射线', choice('mode', '射线模式', [['width', '固定粗细'], ['arc', '固定角度'], ['random', '随机角度']]), range('count', '射线数量', 1, 120), range('innerRadius', '内半径', 0, 1000), range('outerRadius', '外半径', 1, 1400), toggle('fillCanvas', '铺满画布'), range('lineWidth', '粗细 / 底边宽度', .5, 50, .5), range('gapArc', '间隔角度', 0, 90, .1, '°'), color('color', '射线颜色')),
        group('端点与长度', choice('startCap', '射线起点', [['square', '方'], ['round', '圆'], ['pointed', '尖']]), choice('endCap', '射线末端', [['square', '方'], ['round', '圆'], ['pointed', '尖']]), toggle('randLen', '随机长度'), range('randLenMin', '长度下限', 1, 1400), range('randLenMax', '长度上限', 1, 1400)),
        group('随机扇区', range('randMin', '扇形角度下限', 0, 180, .1, '°'), range('randMax', '扇形角度上限', 0, 180, .1, '°'), choice('symmetry', '对称方式', [['none', '无'], ['lr', '左右'], ['tb', '上下']]), seed(), { type: 'note', text: '点选可以隐藏单条射线。内半径为 0 时，起点固定为方头。随机角度才会使用对称方式。' }, button('restoreErased', '恢复全部射线'), button('randomize', '重新随机')),
    ],
    defaults: () => ({ mode: 'width', count: 56, innerRadius: 0, outerRadius: 760, fillCanvas: false, lineWidth: 5, gapArc: 4, color: '#e6dfd2', startCap: 'square', endCap: 'square', randLen: false, randLenMin: 180, randLenMax: 760, randMin: 3, randMax: 15, symmetry: 'none', seed: 7 }),
    render(d, s, e) {
        const list = fan(s, e);
        const inner = Math.max(0, s.innerRadius);
        const startCap = inner > 0 ? s.startCap : 'square';
        const bodies: string[] = [], caps: string[] = [];
        if (s.mode !== 'width' && startCap === 'pointed') {
            for (const ray of list) {
                const a0 = Math.min(ray.a0, ray.a1 ?? ray.a0), a1 = Math.max(ray.a0, ray.a1 ?? ray.a0);
                const mid = (a0 + a1) / 2, tip = polar(e.cx, e.cy, inner, mid);
                let path = `M${fmt(tip.x)} ${fmt(tip.y)}`;
                if (s.endCap === 'round') {
                    const center = polar(e.cx, e.cy, ray.outer, mid), radius = ray.outer * Math.sin((a1 - a0) / 2);
                    path += `L${fmt(center.x + radius * Math.cos(mid + Math.PI))} ${fmt(center.y + radius * Math.sin(mid + Math.PI))}`;
                    path += arcTail(center.x, center.y, Math.max(.5, radius), mid + Math.PI, Math.PI);
                } else {
                    path += `L${fmt(polar(e.cx, e.cy, ray.outer, a0).x)} ${fmt(polar(e.cx, e.cy, ray.outer, a0).y)}`;
                    path += arcTail(e.cx, e.cy, ray.outer, a0, a1 - a0);
                }
                bodies.push(path + 'Z');
            }
        } else if (s.endCap === 'pointed' || startCap === 'pointed') {
            for (const ray of list) {
                const mid = ray.a1 == null ? ray.a0 : (ray.a0 + ray.a1) / 2;
                bodies.push(blade(e.cx, e.cy, mid, inner, ray.outer, s.endCap === 'pointed', s.lineWidth));
                const cap = s.endCap === 'pointed' ? startCap : s.endCap;
                if (cap === 'round') {
                    const base = s.endCap === 'pointed' ? inner : ray.outer;
                    caps.push(arc(e.cx + base * Math.cos(mid), e.cy + base * Math.sin(mid), s.lineWidth / 2, 0, TAU) + 'Z');
                }
            }
        } else if (s.mode === 'width') {
            const lines = list.map(ray => {
                const a = polar(e.cx, e.cy, inner, ray.a0), b = polar(e.cx, e.cy, ray.outer, ray.a0);
                if (s.startCap === 'round' && inner > 0) caps.push(arc(a.x, a.y, s.lineWidth / 2, 0, TAU) + 'Z');
                if (s.endCap === 'round') caps.push(arc(b.x, b.y, s.lineWidth / 2, 0, TAU) + 'Z');
                return `M${fmt(a.x)} ${fmt(a.y)}L${fmt(b.x)} ${fmt(b.y)}`;
            }).join('');
            d.path(lines, { stroke: s.color, width: s.lineWidth, cap: 'butt' });
        } else {
            for (const ray of list) {
                const a0 = Math.min(ray.a0, ray.a1 ?? ray.a0), a1 = Math.max(ray.a0, ray.a1 ?? ray.a0);
                bodies.push(wedge(e.cx, e.cy, a0, a1, inner, ray.outer, startCap, s.endCap));
            }
        }
        if (bodies.length) d.path(bodies.join(''), { fill: s.color });
        if (caps.length) d.path(caps.join(''), { fill: s.color });
    },
    onClick: (s, e, p) => editRay(s, e, p, false),
    onDrag: (s, e, p) => editRay(s, e, p, true),
    onDragEnd(s) { delete s.__lastEdited; },
    randomize(s) { s.seed = 1 + Math.floor(Math.random() * 999999); if (s.mode === 'width') s.mode = 'random'; },
};
