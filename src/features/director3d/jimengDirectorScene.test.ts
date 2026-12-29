import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { compileJimengDirector, importJimengDirector } from './jimengDirectorScene';
import { createJimengPrimitive } from './jimengPrimitive';
import { exportDirector3DPersistedState, parseDirector3DPersistedState } from './director3dPersistence';
import { reducer, useDirector3DStore, type DirectorState } from './useDirector3DStore';
import { parseSmartBuildScene } from './smartBuildScene';
import type { JimengDirectorSource } from './types';
import { Euler, TorusGeometry, Vector3 } from 'three';

let base: DirectorState;
function Initial() { base = useDirector3DStore().state; return null; }
renderToStaticMarkup(React.createElement(Initial));
const source: JimengDirectorSource = { projectId: '6416e918-df10-4050-aa5e-a05194ff1787', nodeId: 'node_af6wzst400', versionId: 'v1', savedDraftVersion: 2, workspace: 'performance' };
const document = () => ({ schema: 'director-stage-document', schemaVersion: 5, space: { upAxis: '+Y', linearUnit: 'meter', rotation: 'degrees-xyz' }, performance: {
    objects: [{ id: 'box', kind: 'model', name: '白模', placementAnchor: 'bottom-center-v1', intrinsicGeometry: { kind: 'cube', sideLength: 2 },
        transform: { position: { x: 1, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 90 }, scale: { x: 1, y: 2, z: 1 } } }],
    cameras: { outputCameraId: 'cam', cameras: [{ id: 'cam', name: '推进', transform: { position: { x: 0, y: 2, z: 7 } }, target: { position: { x: 0, y: 1, z: 0 } }, lens: { fov: 50, roll: 0, aspectRatio: '16:9' },
        tracks: { 'position.x': [{ frame: 0, value: 0, interpolation: 'linear' }, { frame: 24, value: 3, interpolation: 'linear' }] } }] },
    timeline: { fps: 24, durationFrames: 24, clips: [], objectTracks: { box: { 'rotation.z': [{ frame: 0, value: 90, interpolation: 'linear' }, { frame: 24, value: 0, interpolation: 'linear' }] } },
        cameraCutTrack: { clips: [{ id: 'cut', cameraId: 'cam', startFrame: 0, endFrame: 24 }] } },
} });

describe('Jimeng editable director scene bridge', () => {
    it('converts the real bottom-anchor format, including rotated and animated shapes', () => {
        const before = JSON.stringify(base);
        const { scene, warnings } = importJimengDirector(document(), base, source);
        const box = scene.objects.find(o => o.id === 'box')!;
        expect(box.position[0]).toBeCloseTo(-1);
        expect(box.position[1]).toBeCloseTo(0);
        expect(scene.timeline?.objectKeyframes?.at(-1)?.position).toEqual([1, 2, 0]);
        expect(scene.timeline?.keyframes[12].position).toEqual([1.5, 2, 7]);
        expect(warnings).toEqual([]);
        expect(JSON.stringify(base)).toBe(before);
    });
    it('preserves original dimensions, source binding, persistence and undo', () => {
        const imported = importJimengDirector(document(), base, source).scene;
        const changed = reducer(base, { type: 'replace-scene', scene: imported });
        const restored = parseDirector3DPersistedState(JSON.parse(JSON.stringify(exportDirector3DPersistedState(changed))))!;
        expect(restored.jimengDirector).toEqual(source);
        expect(restored.objects.find(o => o.id === 'box')).toMatchObject({ jimengPrimitive: { kind: 'cube', sideLength: 2 } });
        expect(reducer(changed, { type: 'undo' }).objects).toEqual(base.objects);
        const mesh = createJimengPrimitive({ kind: 'torus', majorRadius: 1.2, tubeRadius: 0.1 });
        mesh.computeBoundingBox();
        expect(mesh.boundingBox!.max.x).toBeCloseTo(1.3);
        expect(mesh.boundingBox!.max.y).toBeCloseTo(0.1);
        mesh.dispose();
    });
    it('compiles bounded, ordered batches and reverses the anchor correction', () => {
        const imported = importJimengDirector(document(), base, source).scene;
        imported.timeline!.keyframes = [imported.timeline!.keyframes[0], imported.timeline!.keyframes.at(-1)!];
        const batches = compileJimengDirector(imported);
        expect(batches.every(b => b.length <= 48 && b[0].type === 'workspace.select')).toBe(true);
        const commands = batches.flat();
        expect(commands.find(c => c.type === 'object.add')).toMatchObject({ object: { transform: { position: { x: 1, y: 0, z: 0 } }, intrinsicGeometry: { kind: 'cube', sideLength: 2 } } });
        expect(commands.filter(c => c.type === 'camera.keyframe' && c.channel === 'position.x')).toHaveLength(7);
        expect(commands.find(c => c.type === 'storyboard.add')).toMatchObject({ cameraId: 'cam', durationFrames: 24 });
        const performanceBatch = batches.findIndex(b => b.some(c => c.type === 'workspace.performance'));
        expect(batches.slice(performanceBatch + 1).every(b => b[0].workspace === 'performance')).toBe(true);
    });
    it('does not silently substitute unsupported assets or discard custom curves', () => {
        const remote = document();
        remote.performance.objects.push({ ...remote.performance.objects[0], id: 'character', name: '专属角色', intrinsicGeometry: { kind: 'unknown', sideLength: 1 } });
        const result = importJimengDirector(remote, base, source);
        expect(result.warnings[0]).toContain('专属角色');
        expect(result.scene.objects.some(o => o.id === 'character')).toBe(false);
        const custom = document();
        Object.assign(custom.performance.cameras.cameras[0].tracks['position.x'][0], { tangents: { mode: 'free' } });
        expect(() => importJimengDirector(custom, base, source)).toThrow('曲线切线');
    });
    it('rejects unsupported local models before any remote mutation', () => {
        const scene = parseSmartBuildScene(JSON.stringify({ objects: [{ kind: 'prop', modelId: 'table', name: '木桌', position: [0, 0, 0] }], camera: { position: [3, 2, 6], lookAt: [0, 1, 0] } }), base);
        expect(() => compileJimengDirector(scene)).toThrow('基础白模');
    });
    it('preserves a native ring outline across the CLI horizontal axis convention', () => {
        const native = parseSmartBuildScene(JSON.stringify({ objects: [{ kind: 'geometry', geometry: 'ring', name: '圆环', position: [1, 2, 3], rotation: [20, 35, 15], scale: [2, 1, 0.5] }], camera: { position: [4, 3, 8], lookAt: [0, 1, 0] } }), base, 'scene', 'blockout');
        const object = native.objects.find(o => o.kind === 'geometry')!;
        const command = compileJimengDirector(native).flat().find(c => c.type === 'object.add')!;
        expect(compileJimengDirector(native).flat().some(c => c.type === 'camera.delete' && c.id === 'scene-camera')).toBe(false);
        const remote = document();
        remote.performance.objects = [command.object as any];
        remote.performance.timeline.objectTracks = {} as any;
        const restored = importJimengDirector(remote, base, source).scene.objects.find(o => o.kind === 'geometry')!;
        if (object.kind !== 'geometry' || restored.kind !== 'geometry') throw new Error('missing ring');
        const a = new TorusGeometry(0.5, 0.16, 16, 48), b = createJimengPrimitive(restored.jimengPrimitive!);
        const world = (v: Vector3, o: typeof object) => v.multiply(new Vector3(...o.scale)).applyEuler(new Euler(...o.rotation.map(n => n * Math.PI / 180) as [number, number, number])).add(new Vector3(...o.position));
        for (let i = 0; i < a.attributes.position.count; i += 37) {
            const expected = world(new Vector3().fromBufferAttribute(a.attributes.position, i), object);
            const actual = world(new Vector3().fromBufferAttribute(b.attributes.position, i), restored);
            expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
        }
        a.dispose(); b.dispose();
    });
});
