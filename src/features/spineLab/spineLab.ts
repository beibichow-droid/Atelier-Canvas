import type { MatteMedia } from '../imageMatte/imageMatte';

export const SPINE_ROLES = [
    ['body', '躯干'], ['pelvis', '骨盆'], ['head', '头部'],
    ['armL', '左上臂'], ['forearmL', '左前臂'], ['armR', '右上臂'], ['forearmR', '右前臂'],
    ['thighL', '左大腿'], ['shinL', '左小腿'], ['thighR', '右大腿'], ['shinR', '右小腿'], ['accessory', '配件'],
] as const;
export type SpineRole = typeof SPINE_ROLES[number][0];
export type SpinePart = { id: string; name: string; role: SpineRole; parent: string | null; media: MatteMedia;
    x: number; y: number; angle: number; scale: number; pivotX: number; pivotY: number; order: number; visible: boolean };
export type SpineKey = { time: number; x: number; y: number; angle: number };
export type SpineClip = { id: string; name: string; duration: number; loop: boolean; enabled: boolean; tracks: Record<string, SpineKey[]> };
export type SpineSourceBone = { id: string; name: string; parent: string | null };
export type SpineSource = { skeletonName: string; skeletonData: string; binary: boolean; atlasName: string; atlasText: string;
    pages: { name: string; media: MatteMedia }[]; version: string; boneCount: number; slotCount: number;
    bounds: { x: number; y: number; width: number; height: number } };
export type SpineProject = { name: string; width: number; height: number; parts: SpinePart[]; clips: SpineClip[]; source?: SpineSource };
export type SpinePose = { x: number; y: number; angle: number; scale: number };
export const SPINE_MAX_PARTS = 48;
export const SPINE_MAX_PIXELS = 16_777_216;
const num = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const obj = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
export const emptySpineProject = (): SpineProject => ({ name: '我的角色', width: 640, height: 640, parts: [], clips: [] });

/** Validate saved drafts and imported projects at the boundary, before replacing the current work. */
export function readSpineProject(raw: unknown): SpineProject {
    const v = obj(raw), project = emptySpineProject();
    project.name = typeof v.name === 'string' ? v.name.trim().slice(0, 80) || project.name : project.name;
    project.width = Math.round(num(v.width, 640, 32, 4096)); project.height = Math.round(num(v.height, 640, 32, 4096));
    if (v.source !== undefined) {
        const s = obj(v.source), b = obj(s.bounds);
        if (typeof s.skeletonName !== 'string' || !/^[^/\\]+\.(json|skel|skel\.bytes)$/i.test(s.skeletonName)
            || typeof s.skeletonData !== 'string' || !s.skeletonData || s.skeletonData.length > 12 * 1024 * 1024
            || typeof s.binary !== 'boolean' || (s.binary && !/^[A-Za-z0-9+/]+={0,2}$/.test(s.skeletonData))
            || typeof s.atlasName !== 'string' || !/^[^/\\]+\.atlas(\.txt)?$/i.test(s.atlasName)
            || typeof s.atlasText !== 'string' || !s.atlasText || s.atlasText.length > 2 * 1024 * 1024
            || typeof s.version !== 'string' || !/^4\.2(?:\.|$)/.test(s.version)
            || !Array.isArray(s.pages) || !s.pages.length || s.pages.length > 16
            || ![b.x, b.y, b.width, b.height].every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1_000_000) || b.width <= 0 || b.height <= 0) throw new Error('Spine 原始工程数据无效，目前支持 Spine 4.2。');
        const names = new Set<string>(); let pixels = 0;
        const pages = s.pages.map((rawPage: unknown) => {
            const p = obj(rawPage), m = obj(p.media);
            if (typeof p.name !== 'string' || !p.name || p.name.startsWith('/') || /[\\:\u0000-\u001f]/.test(p.name) || p.name.split('/').some((n: string) => !n || n === '.' || n === '..') || names.has(p.name.toLowerCase())
                || !Number.isInteger(m.width) || !Number.isInteger(m.height) || m.width < 1 || m.height < 1 || m.width > 4092 || m.height > 4092
                || !(typeof m.assetId === 'string' && m.assetId) && !(typeof m.url === 'string' && /^(https?:|data:image\/|asset:)/.test(m.url))) throw new Error('Spine 图集图片无效。');
            names.add(p.name.toLowerCase()); pixels += m.width * m.height;
            return { name: p.name, media: { width: m.width, height: m.height, url: typeof m.url === 'string' ? m.url : '', assetId: typeof m.assetId === 'string' ? m.assetId : undefined, thumbnailUrl: typeof m.thumbnailUrl === 'string' ? m.thumbnailUrl : undefined } };
        });
        if (pixels > SPINE_MAX_PIXELS) throw new Error('Spine 图集总量超过 1677 万像素。');
        project.source = { skeletonName: s.skeletonName, skeletonData: s.skeletonData, binary: s.binary, atlasName: s.atlasName, atlasText: s.atlasText, pages, version: s.version,
            boneCount: num(s.boneCount, 0, 0, 10000), slotCount: num(s.slotCount, 0, 0, 10000), bounds: { x: b.x, y: b.y, width: b.width, height: b.height } };
    }
    if (!Array.isArray(v.parts) || !Array.isArray(v.clips) || v.parts.length > SPINE_MAX_PARTS || v.clips.length > (project.source ? 200 : 20) || (project.source && v.parts.length)) throw new Error('工程的部件或动作列表无效。');
    let pixels = 0;
    project.parts = v.parts.map((rawPart: unknown) => {
        const p = obj(rawPart), m = obj(p.media);
        if (typeof p.id !== 'string' || !/^[\w-]{1,80}$/.test(p.id) || !Number.isInteger(m.width) || !Number.isInteger(m.height) || m.width < 1 || m.height < 1 || m.width > 4092 || m.height > 4092) throw new Error('部件标识或图片尺寸无效。');
        if (!(typeof m.assetId === 'string' && m.assetId) && !(typeof m.url === 'string' && /^(https?:|data:image\/|asset:)/.test(m.url))) throw new Error('部件缺少可恢复的图片。');
        pixels += m.width * m.height;
        return { id: p.id, name: typeof p.name === 'string' ? p.name.slice(0, 80) || '部件' : '部件', role: SPINE_ROLES.some(([role]) => role === p.role) ? p.role : 'accessory',
            parent: typeof p.parent === 'string' ? p.parent : null,
            media: { width: m.width, height: m.height, url: typeof m.url === 'string' ? m.url : '', assetId: typeof m.assetId === 'string' ? m.assetId : undefined,
                thumbnailUrl: typeof m.thumbnailUrl === 'string' ? m.thumbnailUrl : undefined, name: typeof m.name === 'string' ? m.name.slice(0, 120) : undefined },
            x: num(p.x, 0, -16384, 16384), y: num(p.y, 0, -16384, 16384), angle: num(p.angle, 0, -3600, 3600), scale: num(p.scale, 1, .05, 8),
            pivotX: num(p.pivotX, m.width / 2, -4096, 8192), pivotY: num(p.pivotY, m.height / 2, -4096, 8192), order: num(p.order, 0, -1000, 1000), visible: p.visible !== false } as SpinePart;
    });
    if (pixels > SPINE_MAX_PIXELS) throw new Error('部件图片总量超过 1677 万像素，请缩小后导入。');
    orderedSpineParts(project.parts);
    const ids = new Set(project.source ? Array.from({ length: project.source.boneCount }, (_, i) => `source-bone-${i}`) : project.parts.map(p => p.id)), clips = new Set<string>();
    project.clips = v.clips.map((rawClip: unknown) => {
        const c = obj(rawClip), duration = num(c.duration, 1, project.source ? .001 : .1, project.source ? 3600 : 30), tracks: SpineClip['tracks'] = {};
        if (typeof c.id !== 'string' || !/^[\w-]{1,80}$/.test(c.id) || clips.has(c.id)) throw new Error('动作标识无效或重复。');
        clips.add(c.id);
        for (const [id, rawKeys] of Object.entries(obj(c.tracks))) {
            if (!ids.has(id) || !Array.isArray(rawKeys) || rawKeys.length > 600) throw new Error('动作轨道或关键帧无效。');
            const keys = new Map<number, SpineKey>();
            rawKeys.forEach(rawKey => { const k = obj(rawKey), time = num(k.time, 0, 0, duration); keys.set(time, { time, x: num(k.x, 0, -8192, 8192), y: num(k.y, 0, -8192, 8192), angle: num(k.angle, 0, -3600, 3600) }); });
            tracks[id] = [...keys.values()].sort((a, b) => a.time - b.time);
        }
        return { id: c.id, name: typeof c.name === 'string' ? c.name.slice(0, project.source ? 512 : 60) || c.id : c.id, duration, enabled: c.enabled !== false, loop: c.loop === true, tracks };
    });
    return project;
}
export function orderedSpineParts(parts: SpinePart[]): SpinePart[] {
    const byId = new Map(parts.map(p => [p.id, p]));
    if (byId.size !== parts.length) throw new Error('部件标识重复。');
    const state = new Map<string, number>(), sorted: SpinePart[] = [];
    const visit = (p: SpinePart) => {
        if (state.get(p.id) === 1) throw new Error('父子骨骼不能形成循环。');
        if (state.get(p.id) === 2) return;
        state.set(p.id, 1);
        if (p.parent) { const parent = byId.get(p.parent); if (!parent) throw new Error('父骨骼不存在。'); visit(parent); }
        state.set(p.id, 2); sorted.push(p);
    };
    parts.forEach(visit); return sorted;
}
export function spineKeyAt(keys: SpineKey[] | undefined, time: number): SpineKey {
    if (!keys?.length) return { time, x: 0, y: 0, angle: 0 };
    let a = keys[0], b = a;
    for (const key of keys) { if (key.time <= time) a = key; if (key.time >= time) { b = key; break; } b = key; }
    const t = b.time === a.time ? 0 : Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time)));
    return { time, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: a.angle + (b.angle - a.angle) * t };
}
export function spineWorlds(parts: SpinePart[], clip?: SpineClip, time = 0): Map<string, SpinePose> {
    const worlds = new Map<string, SpinePose>();
    for (const p of orderedSpineParts(parts)) {
        const k = spineKeyAt(clip?.tracks[p.id], time), parent = p.parent ? worlds.get(p.parent)! : { x: 0, y: 0, angle: 0, scale: 1 };
        const a = parent.angle * Math.PI / 180, x = (p.x + k.x) * parent.scale, y = (p.y + k.y) * parent.scale;
        worlds.set(p.id, { x: parent.x + x * Math.cos(a) - y * Math.sin(a), y: parent.y + x * Math.sin(a) + y * Math.cos(a), angle: parent.angle + p.angle + k.angle, scale: parent.scale * p.scale });
    }
    return worlds;
}
export function spineLocalPoint(world: { x: number; y: number }, parent?: SpinePose) {
    if (!parent) return world;
    const a = -parent.angle * Math.PI / 180, x = world.x - parent.x, y = world.y - parent.y;
    return { x: (x * Math.cos(a) - y * Math.sin(a)) / parent.scale, y: (x * Math.sin(a) + y * Math.cos(a)) / parent.scale };
}
function keepSpineWorlds(parts: SpinePart[], worlds: Map<string, SpinePose>) {
    orderedSpineParts(parts);
    return parts.map(p => { const w = worlds.get(p.id)!, parent = p.parent ? worlds.get(p.parent)! : undefined;
        return { ...p, ...spineLocalPoint(w, parent), angle: w.angle - (parent?.angle || 0), scale: w.scale / (parent?.scale || 1) }; });
}
export function reparentSpinePart(project: SpineProject, id: string, parent: string | null): SpineProject {
    return { ...project, parts: keepSpineWorlds(project.parts.map(p => p.id === id ? { ...p, parent } : p), spineWorlds(project.parts)) };
}
/** Moving a joint preserves the artwork and all child setup positions. */
export function pivotSpinePart(project: SpineProject, id: string, x: number, y: number): SpineProject {
    const worlds = spineWorlds(project.parts), part = project.parts.find(p => p.id === id)!;
    const w = worlds.get(id)!, a = w.angle * Math.PI / 180, dx = (x - part.pivotX) * w.scale, dy = (y - part.pivotY) * w.scale;
    worlds.set(id, { ...w, x: w.x + dx * Math.cos(a) - dy * Math.sin(a), y: w.y + dx * Math.sin(a) + dy * Math.cos(a) });
    return { ...project, parts: keepSpineWorlds(project.parts.map(p => p.id === id ? { ...p, pivotX: x, pivotY: y } : p), worlds) };
}
export function removeSpinePart(project: SpineProject, id: string): SpineProject {
    const part = project.parts.find(p => p.id === id)!;
    const parts = keepSpineWorlds(project.parts.filter(p => p.id !== id).map(p => p.parent === id ? { ...p, parent: part.parent } : p), spineWorlds(project.parts));
    return { ...project, parts, clips: project.clips.map(c => ({ ...c, tracks: Object.fromEntries(Object.entries(c.tracks).filter(([key]) => key !== id)) })) };
}
const parentRoles: Partial<Record<SpineRole, SpineRole[]>> = { body: ['pelvis'], head: ['body', 'pelvis'], armL: ['body', 'pelvis'], forearmL: ['armL', 'body'], armR: ['body', 'pelvis'], forearmR: ['armR', 'body'], thighL: ['pelvis', 'body'], shinL: ['thighL', 'pelvis'], thighR: ['pelvis', 'body'], shinR: ['thighR', 'pelvis'], accessory: ['body', 'pelvis'] };
export function autoSpineRig(project: SpineProject): SpineProject {
    const worlds = spineWorlds(project.parts), roles = new Map<SpineRole, string>();
    project.parts.forEach(p => { if (!roles.has(p.role)) roles.set(p.role, p.id); });
    return { ...project, parts: keepSpineWorlds(project.parts.map(p => ({ ...p, parent: (parentRoles[p.role] || []).map(role => roles.get(role)).find(id => id && id !== p.id) || null })), worlds) };
}
export function inferSpineRole(name: string): SpineRole {
    const n = name.toLowerCase().replace(/\.(png|webp|jpe?g)$/i, '').replace(/[\s_.-]/g, ''), left = /left|左|l$/.test(n);
    if (/forearm|lowerarm|前臂|小臂/.test(n)) return left ? 'forearmL' : 'forearmR';
    if (/arm|手臂|上臂/.test(n)) return left ? 'armL' : 'armR';
    if (/shin|calf|lowerleg|小腿/.test(n)) return left ? 'shinL' : 'shinR';
    if (/thigh|leg|腿/.test(n)) return left ? 'thighL' : 'thighR';
    if (/head|头/.test(n)) return 'head'; if (/pelvis|hip|骨盆|臀/.test(n)) return 'pelvis'; if (/body|torso|躯干|身体/.test(n)) return 'body';
    return 'accessory';
}
export function putSpineKey(project: SpineProject, clipId: string, partId: string, key: SpineKey): SpineProject {
    return { ...project, clips: project.clips.map(c => c.id !== clipId ? c : { ...c, tracks: { ...c.tracks,
        [partId]: [...(c.tracks[partId] || (project.source ? [{ time: 0, x: 0, y: 0, angle: 0 }, { time: c.duration, x: 0, y: 0, angle: 0 }] : [])).filter(k => Math.abs(k.time - key.time) > .0005), { ...key, time: Math.max(0, Math.min(c.duration, Math.round(key.time * 1000) / 1000)) }].sort((a, b) => a.time - b.time) } }) };
}

/** Original joint-rotation presets. Preview and export both interpolate these same linear keys. */
export function spinePresets(parts: SpinePart[]): SpineClip[] {
    return ([['idle', '呼吸待机', 2, true], ['walk', '轻快行走', 1, true], ['run', '向前奔跑', .64, true], ['wave', '抬手招呼', 1.5, false], ['attack', '蓄力挥击', .8, false]] as const).map(([id, name, duration, loop]) => {
        const tracks: SpineClip['tracks'] = {};
        for (const part of parts) {
            const r = part.role, left = r.endsWith('L'), sign = left ? 1 : -1;
            const keys = Array.from({ length: 17 }, (_, i) => {
                const t = i / 16, cycle = Math.sin(t * Math.PI * 2), stride = cycle * sign;
                let angle = 0, y = 0, x = 0;
                if (id === 'idle') {
                    if (r === 'body' || r === 'pelvis') y = -(Math.sin(t * Math.PI) ** 2) * part.media.height * .025;
                    if (r === 'head') angle = cycle * 1.5;
                    if (r.startsWith('arm')) angle = cycle * sign * 3;
                } else if (id === 'walk' || id === 'run') {
                    const fast = id === 'run';
                    if (r.startsWith('thigh')) angle = stride * (fast ? 36 : 23);
                    if (r.startsWith('shin')) angle = Math.max(0, -stride) * (fast ? 58 : 32);
                    if (r.startsWith('arm')) angle = -stride * (fast ? 32 : 19);
                    if (r.startsWith('forearm')) angle = -10 - Math.max(0, stride) * (fast ? 32 : 12);
                    if (r === 'pelvis' || (r === 'body' && !parts.some(p => p.role === 'pelvis'))) y = -Math.abs(cycle) * part.media.height * (fast ? .065 : .03);
                    if (r === 'body') angle = fast ? 7 : cycle * 2;
                } else if (id === 'wave') {
                    const lift = Math.sin(Math.PI * t) ** 2;
                    if (r === 'armR') angle = -105 * lift;
                    if (r === 'forearmR') angle = lift * (-28 + Math.sin(t * Math.PI * 8) * 22);
                    if (r === 'head') angle = lift * -5;
                } else {
                    const windup = t < .375 ? -t / .375 : t < .625 ? -1 + (t - .375) / .25 * 2 : 1 - (t - .625) / .375;
                    if (r === 'body') angle = windup * 12;
                    if (r === 'armR') angle = windup * 72;
                    if (r === 'forearmR') angle = windup * 30;
                    if (r === 'pelvis') x = Math.max(0, windup) * part.media.width * .06;
                }
                return { time: duration * t, x, y, angle };
            });
            if (keys.some(k => k.x || k.y || k.angle)) tracks[part.id] = keys;
        }
        const clip: SpineClip = { id, name, duration, loop, enabled: true, tracks };
        if (id !== 'wave') plantSpinePresetFeet(parts, clip);
        return clip;
    });
}
/** Bake two-bone foot contacts into ordinary keys, so preview and exported animation stay identical. */
function plantSpinePresetFeet(parts: SpinePart[], clip: SpineClip) {
    const root = parts.find(p => p.role === 'pelvis') || parts.find(p => p.role === 'body');
    if (!root) return;
    const setup = spineWorlds(parts), legs = (['L', 'R'] as const).flatMap(side => {
        const thigh = parts.find(p => p.role === `thigh${side}` && p.parent === root.id), shin = parts.find(p => p.role === `shin${side}` && p.parent === thigh?.id);
        if (!thigh || !shin) return [];
        const foot = { x: shin.media.width / 2 - shin.pivotX, y: shin.media.height - 1 - shin.pivotY }, w = setup.get(shin.id)!, a = w.angle * Math.PI / 180;
        const upper = Math.hypot(shin.x, shin.y) * setup.get(thigh.id)!.scale, lower = Math.hypot(foot.x, foot.y) * w.scale;
        if (upper < .01 || lower < .01) return [];
        return [{ thigh, shin, foot, upper, lower, offset: side === 'L' ? 0 : .5, ground: { x: w.x + (foot.x * Math.cos(a) - foot.y * Math.sin(a)) * w.scale, y: w.y + (foot.x * Math.sin(a) + foot.y * Math.cos(a)) * w.scale } }];
    });
    if (!legs.length) return;
    const reach = Math.min(...legs.map(l => l.upper + l.lower)), running = clip.id === 'run', gait = running || clip.id === 'walk', parentScale = root.parent ? setup.get(root.parent)!.scale : 1;
    const rootKeys = clip.tracks[root.id] || Array.from({ length: 17 }, (_, i) => ({ time: clip.duration * i / 16, x: 0, y: 0, angle: 0 }));
    clip.tracks[root.id] = rootKeys.map(k => ({ ...k, y: gait ? reach * ((running ? .12 : .045) + (running ? .035 : .015) * Math.cos(k.time / clip.duration * Math.PI * 4)) / parentScale : clip.id === 'idle' ? Math.abs(k.y) * .5 : k.y + reach * .025 * Math.sin(k.time / clip.duration * Math.PI) ** 2 / parentScale }));
    for (const leg of legs) {
        const thighKeys: SpineKey[] = [], shinKeys: SpineKey[] = [];
        for (const key of rootKeys) {
            const t = key.time / clip.duration, phase = (t + leg.offset) % 1, contact = running ? .375 : .625, swing = Math.max(0, (phase - contact) / (1 - contact)), stride = reach * (running ? .32 : .18);
            const target = { x: leg.ground.x + (gait ? phase <= contact ? stride * (1 - 2 * phase / contact) : stride * (-1 + 2 * (swing * swing * (3 - 2 * swing))) : 0), y: leg.ground.y - (gait ? Math.sin(swing * Math.PI) * reach * (running ? .42 : .14) : 0) };
            const worlds = spineWorlds(parts, clip, key.time), hip = worlds.get(leg.thigh.id)!, parent = worlds.get(root.id)!;
            const dx = target.x - hip.x, dy = target.y - hip.y, distance = Math.max(Math.abs(leg.upper - leg.lower) + .0001, Math.min(leg.upper + leg.lower - .0001, Math.hypot(dx, dy))), direction = Math.atan2(dy, dx);
            const cosine = (value: number) => Math.acos(Math.max(-1, Math.min(1, value)));
            const upperAngle = direction - cosine((leg.upper ** 2 + distance ** 2 - leg.lower ** 2) / (2 * leg.upper * distance));
            const lowerAngle = direction + cosine((leg.lower ** 2 + distance ** 2 - leg.upper ** 2) / (2 * leg.lower * distance));
            const thighAngle = (upperAngle - Math.atan2(leg.shin.y, leg.shin.x)) * 180 / Math.PI, shinAngle = (lowerAngle - Math.atan2(leg.foot.y, leg.foot.x)) * 180 / Math.PI;
            thighKeys.push({ time: key.time, x: 0, y: 0, angle: thighAngle - parent.angle - leg.thigh.angle });
            shinKeys.push({ time: key.time, x: 0, y: 0, angle: shinAngle - thighAngle - leg.shin.angle });
        }
        clip.tracks[leg.thigh.id] = thighKeys; clip.tracks[leg.shin.id] = shinKeys;
    }
}
export const spineBoneName = (part: SpinePart) => `part_${part.id}`;
export function spineJson(project: SpineProject) {
    if (!project.parts.length) throw new Error('请先导入部件。');
    const sorted = orderedSpineParts(project.parts), draw = [...project.parts].sort((a, b) => a.order - b.order);
    const names = new Map(sorted.map(p => [p.id, spineBoneName(p)]));
    return { skeleton: { spine: '4.2', x: 0, y: -project.height, width: project.width, height: project.height, fps: 30, images: './images/' },
        bones: [{ name: 'root' }, ...sorted.map(p => ({ name: names.get(p.id)!, parent: p.parent ? names.get(p.parent)! : 'root', x: p.x, y: -p.y, rotation: -p.angle, scaleX: p.scale, scaleY: p.scale, length: p.media.height * .5 }))],
        slots: draw.map(p => ({ name: `slot_${p.id}`, bone: names.get(p.id)!, attachment: p.visible ? names.get(p.id)! : undefined })),
        skins: [{ name: 'default', attachments: Object.fromEntries(draw.map(p => [`slot_${p.id}`, { [names.get(p.id)!]: { type: 'region', path: names.get(p.id)!, x: p.media.width / 2 - p.pivotX, y: p.pivotY - p.media.height / 2, width: p.media.width, height: p.media.height } }])) }],
        animations: Object.fromEntries(project.clips.filter(c => c.enabled).map(c => [c.id, { bones: Object.fromEntries(Object.entries(c.tracks).filter(([, keys]) => keys.length).map(([id, keys]) => [names.get(id)!, {
            rotate: keys.map(k => ({ time: k.time, value: -k.angle })), translate: keys.map(k => ({ time: k.time, x: k.x, y: -k.y })),
        }])), slots: {}, ...(!Object.values(c.tracks).some(keys => keys.some(k => k.time === c.duration)) ? { events: [{ time: c.duration, name: 'clip_end' }] } : {}) }])),
        events: { clip_end: {} } };
}

/** Best-fit free rectangles; unlike the reference's row packing, spaces can be reused below short images. */
export function spineAtlasLayout(parts: SpinePart[]) {
    if (!parts.length) throw new Error('没有可以打包的部件。');
    const sorted = [...parts].sort((a, b) => Math.max(b.media.width, b.media.height) - Math.max(a.media.width, a.media.height));
    for (let size = 64; size <= 4096; size *= 2) {
        let free = [{ x: 0, y: 0, width: size, height: size }];
        const regions: { id: string; name: string; x: number; y: number; width: number; height: number }[] = [];
        for (const part of sorted) {
            const width = part.media.width + 4, height = part.media.height + 4;
            const candidates = free.filter(r => r.width >= width && r.height >= height).sort((a, b) => a.width * a.height - b.width * b.height);
            const space = candidates[0]; if (!space) break;
            free = free.filter(r => r !== space);
            free.push({ x: space.x + width, y: space.y, width: space.width - width, height }, { x: space.x, y: space.y + height, width: space.width, height: space.height - height });
            regions.push({ id: part.id, name: spineBoneName(part), x: space.x + 2, y: space.y + 2, width: part.media.width, height: part.media.height });
        }
        if (regions.length === parts.length) return { width: size, height: size, regions };
    }
    throw new Error('部件无法装入 4096 × 4096 图集，请缩小素材。');
}
export function spineAtlasText(layout: ReturnType<typeof spineAtlasLayout>) {
    return `character.png\nsize: ${layout.width}, ${layout.height}\nfilter: Nearest, Nearest\nrepeat: none\npma: false\n${layout.regions.map(r => `${r.name}\n  bounds: ${r.x}, ${r.y}, ${r.width}, ${r.height}\n`).join('')}`;
}
