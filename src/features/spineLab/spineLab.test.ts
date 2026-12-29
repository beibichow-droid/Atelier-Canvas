import { describe, expect, it } from 'vitest';
import { autoSpineRig, emptySpineProject, inferSpineRole, orderedSpineParts, pivotSpinePart, putSpineKey, readSpineProject, removeSpinePart, reparentSpinePart, spineAtlasLayout, spineAtlasText, spineJson, spineKeyAt, spinePresets, spineWorlds, type SpinePart, type SpinePose, type SpineProject } from './spineLab';

const part = (id: string, role: SpinePart['role'], x: number, y: number, parent: string | null = null): SpinePart => ({ id, role, name: '重复的显示名称', parent, x, y, angle: 0, scale: 1, pivotX: 12, pivotY: 8, order: 0, visible: true, media: { url: '', assetId: `asset-${id}`, width: 24, height: 60 } });
const project = (): SpineProject => ({ ...emptySpineProject(), parts: [part('body', 'body', 200, 200), part('arm', 'armR', 35, 10, 'body'), part('hand', 'forearmR', 0, 50, 'arm')], clips: [] });
const near = (a: ReturnType<typeof spineWorlds>, b: ReturnType<typeof spineWorlds>, ids: string[]) => ids.forEach(id => { const x = a.get(id)!, y = b.get(id)!; expect(x.x).toBeCloseTo(y.x); expect(x.y).toBeCloseTo(y.y); expect(x.angle).toBeCloseTo(y.angle); expect(x.scale).toBeCloseTo(y.scale); });

describe('Spine animation project', () => {
    it('rejects cycles, missing parents, duplicate IDs and broken media before accepting a project', () => {
        const p = project(); p.parts[0].parent = 'hand'; expect(() => orderedSpineParts(p.parts)).toThrow('循环');
        p.parts[0].parent = 'gone'; expect(() => orderedSpineParts(p.parts)).toThrow('不存在');
        p.parts[0].parent = null; p.parts[1].id = 'body'; expect(() => readSpineProject(p)).toThrow('重复');
        const broken = project(); broken.parts[0].media = { ...broken.parts[0].media, assetId: undefined }; expect(() => readSpineProject(broken)).toThrow('图片');
        expect(() => readSpineProject({ ...emptySpineProject(), parts: 'bad' })).toThrow();
    });
    it('restores persistent originals, explicit zero pivots and all saved keyframes', () => {
        const p = project(); p.parts[0].pivotX = 0; p.parts[0].pivotY = 0; p.clips = spinePresets(p.parts);
        const restored = readSpineProject(JSON.parse(JSON.stringify(p)));
        expect(JSON.parse(JSON.stringify(restored))).toEqual(JSON.parse(JSON.stringify(p)));
        expect(inferSpineRole('左前臂.png')).toBe('forearmL'); expect(inferSpineRole('right_lower_leg')).toBe('shinR');
    });
    it('reparents in rotated/scaled space without moving any setup artwork', () => {
        const p = project(); p.parts[0].angle = 37; p.parts[0].scale = 1.8; p.parts[1].angle = -12;
        const next = reparentSpinePart(p, 'hand', 'body'); near(spineWorlds(p.parts), spineWorlds(next.parts), ['body', 'arm', 'hand']);
        expect(() => reparentSpinePart(p, 'body', 'hand')).toThrow('循环'); expect(p.parts[2].parent).toBe('arm');
    });
    it('moves a joint without shifting its artwork or child setup position', () => {
        const p = project(); p.parts[0].angle = 33; p.parts[0].scale = 1.3;
        const before = spineWorlds(p.parts), next = pivotSpinePart(p, 'arm', 0, 0), after = spineWorlds(next.parts);
        near(before, after, ['body', 'hand']);
        const old = before.get('arm')!, current = after.get('arm')!, a = old.angle * Math.PI / 180;
        expect(current.x).toBeCloseTo(old.x + (-12 * Math.cos(a) + 8 * Math.sin(a)) * old.scale);
        expect(current.y).toBeCloseTo(old.y + (-12 * Math.sin(a) - 8 * Math.cos(a)) * old.scale);
        expect(next.parts[1].pivotX).toBe(0);
    });
    it('auto rig preserves the setup pose and deleting a parent preserves surviving setup poses', () => {
        const p = project(); p.parts[1].parent = null; p.parts[2].parent = null;
        const rigged = autoSpineRig(p); near(spineWorlds(p.parts), spineWorlds(rigged.parts), ['body', 'arm', 'hand']);
        expect(rigged.parts[1].parent).toBe('body'); expect(rigged.parts[2].parent).toBe('arm');
        rigged.clips = spinePresets(rigged.parts); const removed = removeSpinePart(rigged, 'arm');
        near(spineWorlds(rigged.parts), spineWorlds(removed.parts), ['body', 'hand']);
        expect(removed.parts.find(p => p.id === 'hand')!.parent).toBe('body'); expect(removed.clips.every(c => !c.tracks.arm)).toBe(true);
    });
    it('key edits replace the selected instant, sort frames, and retain other bones and clips', () => {
        const p = project(); p.clips = spinePresets(p.parts);
        const next = putSpineKey(putSpineKey(p, 'wave', 'hand', { time: .4, x: 8, y: -3, angle: 45 }), 'wave', 'hand', { time: .4, x: 11, y: 0, angle: 80 });
        const keys = next.clips.find(c => c.id === 'wave')!.tracks.hand;
        expect(keys.filter(k => k.time === .4)).toEqual([{ time: .4, x: 11, y: 0, angle: 80 }]);
        expect(next.clips[0]).toBe(p.clips[0]); expect(spineKeyAt([{ time: 0, x: 0, y: 2, angle: 10 }, { time: 1, x: 8, y: 6, angle: 50 }], .5)).toEqual({ time: .5, x: 4, y: 4, angle: 30 });
    });
    it('loop presets close, animate actual joints, and match exported linear keys with Y/angle conversion', () => {
        const p = project(); p.clips = spinePresets(p.parts);
        p.clips.filter(c => c.loop).forEach(c => Object.values(c.tracks).forEach(keys => { expect(keys[0].angle).toBeCloseTo(keys.at(-1)!.angle); expect(keys[0].y).toBeCloseTo(keys.at(-1)!.y); }));
        const wave = p.clips.find(c => c.id === 'wave')!, json = spineJson(p);
        expect(wave.tracks.arm.some(k => Math.abs(k.angle) > 90)).toBe(true);
        const track = json.animations.wave.bones.part_arm;
        wave.tracks.arm.forEach((k, i) => { expect(track.rotate[i].value).toBe(-k.angle); expect(track.translate[i].y).toBe(-k.y); });
        const t = .39, sampled = spineKeyAt(wave.tracks.arm, t), exported = spineKeyAt(track.rotate.map((r, i) => ({ time: r.time, angle: -r.value, x: track.translate[i].x, y: -track.translate[i].y })), t);
        expect(exported).toEqual(sampled);
    });
    it('exports selected actions only, unique names, correct slot order and pivot offsets', () => {
        const p = project(); p.clips = spinePresets(p.parts).map(c => ({ ...c, enabled: c.id === 'attack' })); p.parts[0].order = 10; p.parts[1].visible = false;
        const json = spineJson(p);
        expect(Object.keys(json.animations)).toEqual(['attack']); expect(json.bones.map(b => b.name)).toEqual(['root', 'part_body', 'part_arm', 'part_hand']);
        expect(json.slots.at(-1)!.bone).toBe('part_body'); expect(json.slots.find(s => s.bone === 'part_arm')!.attachment).toBeUndefined();
        expect(json.skins[0].attachments.slot_body.part_body).toMatchObject({ x: 0, y: -22, width: 24, height: 60 });
        expect(json.bones[2]).toMatchObject({ parent: 'part_body', x: 35, y: -10 });
    });
    it('keeps stationary feet planted and both gaits grounded without backwards knees, while retaining breathing', () => {
        const parts = [part('hip', 'pelvis', 200, 180), part('torso', 'body', 0, -30, 'hip'), part('left', 'thighL', -10, 12, 'hip'), part('left-foot', 'shinL', 0, 38, 'left'), part('right', 'thighR', 10, 12, 'hip'), part('right-foot', 'shinR', 0, 38, 'right')];
        const point = (w: SpinePose, x: number, y: number) => ({ x: w.x + w.scale * (x * Math.cos(w.angle * Math.PI / 180) - y * Math.sin(w.angle * Math.PI / 180)), y: w.y + w.scale * (x * Math.sin(w.angle * Math.PI / 180) + y * Math.cos(w.angle * Math.PI / 180)) });
        const setup = spineWorlds(parts), presets = spinePresets(parts);
        for (const clip of presets) for (let f = 0; f <= 64; f++) {
            const t = f / 64, worlds = spineWorlds(parts, clip, clip.duration * t);
            for (const [thigh, foot, offset] of [['left', 'left-foot', 0], ['right', 'right-foot', .5]] as const) {
                const p = parts.find(p => p.id === foot)!, base = point(setup.get(foot)!, p.media.width / 2 - p.pivotX, p.media.height - 1 - p.pivotY), current = point(worlds.get(foot)!, p.media.width / 2 - p.pivotX, p.media.height - 1 - p.pivotY);
                expect(current.y).toBeLessThanOrEqual(base.y + .6);
                if (['idle', 'wave', 'attack'].includes(clip.id)) expect(Math.hypot(current.x - base.x, current.y - base.y), clip.id).toBeLessThan(clip.id === 'attack' ? .6 : .1);
                else if ((t + offset) % 1 <= (clip.id === 'run' ? .375 : .625)) expect(Math.abs(current.y - base.y), `${clip.id} frame ${f} ${foot}`).toBeLessThan(.6);
                const hip = worlds.get(thigh)!, knee = worlds.get(foot)!, a = { x: knee.x - hip.x, y: knee.y - hip.y }, b = { x: current.x - knee.x, y: current.y - knee.y };
                expect(a.x * b.y - a.y * b.x).toBeGreaterThanOrEqual(-.01);
            }
        }
        const idle = presets.find(c => c.id === 'idle')!;
        expect(spineWorlds(parts, idle, idle.duration / 2).get('torso')!.y).not.toBeCloseTo(setup.get('torso')!.y);
        for (const clip of presets.filter(c => c.loop)) for (const keys of Object.values(clip.tracks)) {
            expect(keys[0].angle).toBeCloseTo(keys.at(-1)!.angle); expect(keys[0].y).toBeCloseTo(keys.at(-1)!.y);
        }
        expect(parts.every(p => p.angle === 0)).toBe(true);
    });
    it('packs nonoverlapping atlas regions, leaves padding and rejects oversize input', () => {
        const p = project(), layout = spineAtlasLayout(p.parts);
        for (const a of layout.regions) { expect(a.x).toBeGreaterThanOrEqual(2); expect(a.x + a.width + 2).toBeLessThanOrEqual(layout.width);
            for (const b of layout.regions.filter(b => b.id !== a.id)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
        }
        expect(spineAtlasText(layout)).toContain('pma: false'); expect(spineAtlasText(layout)).toContain('bounds:');
        p.parts[0].media.width = 4093; expect(() => spineAtlasLayout(p.parts)).toThrow('4096');
    });
});
