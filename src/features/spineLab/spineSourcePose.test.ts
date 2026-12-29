import { expect, it } from 'vitest';
import { AtlasAttachmentLoader, Skeleton, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-webgl';
import { applySpineSourcePose, spineSourceDragKey } from './spineSourcePose';
import { emptySpineProject, putSpineKey, readSpineProject, spineKeyAt, type SpineSource } from './spineLab';

it('layers saved bone keys over original animation without accumulating offsets or changing the source', () => {
    const source = { skeleton: { spine: '4.2' }, bones: [{ name: 'root', rotation: 23, scaleX: -2, scaleY: .7, shearY: 12 }, { name: 'head', parent: 'root', x: 20, y: 30, rotation: 8 }],
        animations: { idle: { bones: { head: { translate: [{ x: 0, y: 0 }, { time: 1, x: 10, y: 20 }], rotate: [{ value: 0 }, { time: 1, value: 40 }] } } } } };
    const original = JSON.stringify(source), data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData(source), rig = new Skeleton(data);
    applySpineSourcePose(rig, 'idle', .5); const base = { x: rig.bones[1].x, y: rig.bones[1].y, angle: rig.bones[1].rotation };
    const tracks = { 'source-bone-1': [{ time: 0, x: 30, y: -12, angle: 17 }] };
    applySpineSourcePose(rig, 'idle', .5, tracks);
    expect(rig.bones[1].x).toBeCloseTo(base.x + 30); expect(rig.bones[1].y).toBeCloseTo(base.y - 12); expect(rig.bones[1].rotation).toBeCloseTo(base.angle + 17);
    const parent = rig.bones[0], key = { time: .5, x: 30, y: -12, angle: 17 }, moved = spineSourceDragKey(key, parent, 42, -18), dx = moved.x - key.x, dy = moved.y - key.y;
    expect(parent.a * dx + parent.b * dy).toBeCloseTo(42); expect(parent.c * dx + parent.d * dy).toBeCloseTo(-18);
    applySpineSourcePose(rig, 'idle', .5, tracks); expect(rig.bones[1].x).toBeCloseTo(base.x + 30);
    applySpineSourcePose(rig, 'idle', .5); expect(rig.bones[1].x).toBeCloseTo(base.x); expect(JSON.stringify(source)).toBe(original);
    expect(spineSourceDragKey(key, { a: 0, b: 0, c: 0, d: 0 }, 42, -18)).toEqual(key);
});

it('persists imported bone tracks, keeps the untouched ends of the original action, and rejects unknown bones', () => {
    const source: SpineSource = { skeletonName: 'pet.skel', skeletonData: 'AA==', binary: true, atlasName: 'pet.atlas', atlasText: 'pet.png', version: '4.2', boneCount: 2, slotCount: 1,
        bounds: { x: 0, y: 0, width: 50, height: 50 }, pages: [{ name: 'pet.png', media: { width: 64, height: 64, url: '', assetId: 'pet-atlas' } }] };
    const before = { ...emptySpineProject(), source, clips: [{ id: 'source-0', name: 'idle', duration: 1, loop: true, enabled: true, tracks: {} }] };
    const edited = putSpineKey(before, 'source-0', 'source-bone-1', { time: .5, x: 30, y: -12, angle: 17 }), restored = readSpineProject(JSON.parse(JSON.stringify(edited))), keys = restored.clips[0].tracks['source-bone-1'];
    expect(keys).toHaveLength(3); expect(spineKeyAt(keys, 0)).toMatchObject({ x: 0, y: 0, angle: 0 }); expect(spineKeyAt(keys, 1)).toMatchObject({ x: 0, y: 0, angle: 0 });
    expect(spineKeyAt(keys, .5)).toMatchObject({ x: 30, y: -12, angle: 17 }); expect(before.clips[0].tracks).toEqual({});
    expect(() => readSpineProject(putSpineKey(before, 'source-0', 'source-bone-9', { time: .5, x: 1, y: 0, angle: 0 }))).toThrow('轨道');
});
