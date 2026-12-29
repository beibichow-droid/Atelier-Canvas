import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { applySmartCameraPlans, parseSmartBuildScene } from './smartBuildScene';
import { cameraAtFrame } from './sceneVisibility';
import { sampleCameraChannel } from './timelineChannels';
import type { CameraObject } from './types';
import { parseDirector3DPersistedState } from './director3dPersistence';
import { reducer, useDirector3DStore, type DirectorState } from './useDirector3DStore';
import { resolveCanvasNodeCreationDescriptor } from '../../app/canvasNodes/canvasNodeCreationPolicy';

let base: DirectorState;
function InitialState() { base = useDirector3DStore().state; return null; }
renderToStaticMarkup(React.createElement(InitialState));
const fixture = () => ({
    objects: [
        { kind: 'prop', modelId: 'table', name: '木桌', position: [0, 0, 0] },
        { kind: 'geometry', geometry: 'box', name: '地板', position: [0, -0.1, 0], scale: [8, 0.2, 8] },
    ],
    camera: { position: [6, 4, 8], lookAt: [0, 1, 0], fov: 45 },
});

describe('smart camera plans', () => {
    const scene = () => parseSmartBuildScene(JSON.stringify(fixture()), base);
    it('plays a full orbit instead of holding identical endpoints, and preserves the old scene', () => {
        const before = scene();
        const result = applySmartCameraPlans([{ segments: [{ kind: 'orbit', degrees: 360, durationSeconds: 12 }] }], before);
        const camera = result.objects[0] as CameraObject;
        expect(result.objects.slice(1)).toEqual(before.objects);
        expect(cameraAtFrame(result.objects, 100, 360)?.id).toBe(camera.id);
        const keys = result.timeline!.keyframes;
        expect(keys).toHaveLength(17);
        expect(keys[0].position[0]).toBeCloseTo(keys.at(-1)!.position[0]);
        expect(sampleCameraChannel(result.timeline!, camera.id, 144)!.position).not.toEqual(camera.position);
        expect(result.timeline!.workAreaEnd).toBe(287);
    });
    it('joins push/orbit/pull in one continuous shot with unique frames', () => {
        const result = applySmartCameraPlans([{ segments: [
            { kind: 'dolly_in', durationSeconds: 4 }, { kind: 'orbit', durationSeconds: 8 }, { kind: 'dolly_out', durationSeconds: 4 },
        ] }], scene());
        const keys = result.timeline!.keyframes;
        expect(new Set(keys.map(k => k.cameraId)).size).toBe(1);
        expect(new Set(keys.map(k => k.frame)).size).toBe(keys.length);
        expect(keys.filter(k => k.frame === 96)).toHaveLength(1);
        expect(keys.filter(k => k.frame === 288)).toHaveLength(1);
        expect(keys.at(-1)!.frame).toBe(383);
        expect(result.timeline!.durationSeconds).toBe(16);
    });
    it('places multiple generated shots in sequential playable clips', () => {
        const result = applySmartCameraPlans([
            { segments: [{ kind: 'dolly_in', durationSeconds: 4 }] },
            { segments: [{ kind: 'crane_up', durationSeconds: 4 }] },
        ], scene());
        expect(cameraAtFrame(result.objects, 95, 360)?.id).toBe(result.objects[0].id);
        expect(cameraAtFrame(result.objects, 96, 360)?.id).toBe(result.objects[1].id);
        expect(result.timeline!.workAreaEnd).toBe(191);
    });
    it('copies keys to independent ids and supports persistence and one-step undo', () => {
        const original = applySmartCameraPlans([{ segments: [{ kind: 'orbit', durationSeconds: 12 }] }], scene());
        const copied = parseSmartBuildScene(JSON.stringify({ cameraPlans: [{ copyKeyframes: true }] }), original, 'camera');
        const keys = copied.timeline!.keyframes.filter(k => k.cameraId === copied.objects[0].id);
        expect(keys.map(k => k.position)).toEqual(original.timeline!.keyframes.map(k => k.position));
        expect(keys.every(k => !original.timeline!.keyframes.some(old => old.id === k.id))).toBe(true);
        expect(copied.objects.slice(1)).toEqual(original.objects);
        expect(parseDirector3DPersistedState(JSON.parse(JSON.stringify(copied)))!.timeline!.keyframes).toHaveLength(34);
        const before = reducer(base, { type: 'replace-scene', scene: original });
        const after = reducer(before, { type: 'replace-scene', scene: copied });
        expect(reducer(after, { type: 'undo' }).timeline).toEqual(before.timeline);
    });
    it('builds the scene and requested animation together without a covering static camera', () => {
        const result = parseSmartBuildScene(JSON.stringify({ ...fixture(), cameraPlans: [{ segments: [{ kind: 'orbit', durationSeconds: 12 }] }] }), base);
        expect(result.objects.filter(o => o.kind === 'camera')).toHaveLength(1);
        expect(cameraAtFrame(result.objects, 100, 288)?.id).toBe(result.timeline!.keyframes[0].cameraId);
        expect(result.timeline!.durationSeconds).toBe(12);
    });
    it.each([
        [{ copyKeyframes: true }],
        [{ sourceCameraId: 'missing', segments: [{ kind: 'orbit' }] }],
        [{ segments: [{ kind: 'execute', durationSeconds: 12 }] }],
        [{ segments: [{ kind: 'orbit', durationSeconds: 10000 }] }],
        [{ segments: [{ kind: 'path', cameraPoints: [[0, 0, 0]], targetPoints: [] }] }],
    ])('rejects invalid plans before writing: %j', plan => {
        const before = scene();
        const snapshot = JSON.stringify(before);
        expect(() => applySmartCameraPlans([plan], before)).toThrow();
        expect(JSON.stringify(before)).toBe(snapshot);
    });
});

describe('smart build scene', () => {
    it('creates the existing persistent director node type', () => {
        expect(resolveCanvasNodeCreationDescriptor('smart-build')).toEqual({
            createType: 'director-3d', name: '智能搭建', defaultSettings: { smartBuild: true },
        });
    });
    it('builds editable objects and matching camera/shot, survives reopening without extra characters', () => {
        const scene = parseSmartBuildScene('```json\n' + JSON.stringify(fixture()) + '\n```', base);
        expect(scene.objects).toHaveLength(3);
        expect(scene.objects[1]).toMatchObject({ kind: 'prop', prop: 'table', modelId: 'table', scale: [1, 1, 1] });
        expect(scene.shots?.[0].cameraId).toBe(scene.objects[0].id);
        const restored = parseDirector3DPersistedState(JSON.parse(JSON.stringify(scene)))!;
        function Reopen() {
            const { state } = useDirector3DStore(restored);
            expect(state.objects).toEqual(scene.objects);
            expect(state.activeShotId).toBe(scene.activeShotId);
            return null;
        }
        renderToStaticMarkup(React.createElement(Reopen));
    });
    it('replaces scene in one undo step and restores objects, settings and timeline on undo', () => {
        const scene = parseSmartBuildScene(JSON.stringify(fixture()), base);
        const next = reducer(base, { type: 'replace-scene', scene });
        expect(next.past).toHaveLength(1);
        const undone = reducer(next, { type: 'undo' });
        expect(undone.objects).toEqual(base.objects);
        expect(undone.settings).toEqual(base.settings);
        expect(undone.timeline).toEqual(base.timeline);
        expect(reducer(undone, { type: 'redo' }).objects).toEqual(scene.objects);
    });
    it('drops executable, remote resource and hierarchy fields', () => {
        const source = fixture();
        Object.assign(source.objects[0], { modelUrl: 'https://invalid.test/model.glb', parentId: 'unknown', id: '__proto__', code: 'alert(1)' });
        const scene = parseSmartBuildScene(JSON.stringify(source), base);
        expect(scene.objects[1]).not.toHaveProperty('modelUrl');
        expect(scene.objects[1]).not.toHaveProperty('parentId');
        expect(scene.objects[1]).not.toHaveProperty('code');
        expect(scene.objects[1].id).not.toBe('__proto__');
    });
    it('keeps generated prototype parts editable with their dimensions, orientation and camera motion', () => {
        const parts = [
            { kind: 'geometry', geometry: 'cylinder', name: '飞机·机身', position: [0, 2, 0], scale: [1, 6, 1], rotation: [-90, 0, 0] },
            { kind: 'geometry', geometry: 'cone', name: '飞机·机鼻', position: [0, 2, -3.5], scale: [1, 1, 1], rotation: [-90, 0, 0] },
            { kind: 'geometry', geometry: 'box', name: '飞机·左翼', position: [-2, 2, 0], scale: [4, 0.12, 1.5], rotation: [0, -15, 0] },
            { kind: 'geometry', geometry: 'box', name: '飞机·右翼', position: [2, 2, 0], scale: [4, 0.12, 1.5], rotation: [0, 15, 0] },
        ];
        const scene = parseSmartBuildScene(JSON.stringify({ ...fixture(), objects: parts, cameraPlans: [{ segments: [{ kind: 'orbit', durationSeconds: 12 }] }] }), base, 'scene', 'blockout');
        const restored = parseDirector3DPersistedState(JSON.parse(JSON.stringify(scene)))!;
        const geometry = restored.objects.filter(o => o.kind === 'geometry');
        expect(geometry).toHaveLength(parts.length);
        parts.forEach((part, index) => expect(geometry[index]).toMatchObject(part));
        expect(restored.objects.some(o => o.kind === 'prop')).toBe(false);
        expect(restored.timeline!.keyframes).toHaveLength(17);
    });
    it.each([
        { kind: 'prop', modelId: 'sedan', name: '坦克', position: [0, 0, 0] },
        { kind: 'character', name: '飞机', position: [0, 0, 0] },
    ])('rejects stock assets masquerading as prototype parts without mutating the scene: %j', object => {
        const before = JSON.stringify(base);
        expect(() => parseSmartBuildScene(JSON.stringify({ ...fixture(), objects: [object] }), base, 'scene', 'blockout')).toThrow('几何雏形');
        expect(JSON.stringify(base)).toBe(before);
    });
    it.each([
        { kind: 'prop', modelId: 'missing', position: [0, 0, 0] },
        { kind: 'geometry', geometry: 'box', position: [0, null, 0] },
        { kind: 'geometry', geometry: 'box', position: [0, 0, 0], scale: [-1, 1, 1] },
        { kind: 'character', pose: 'fly', position: [0, 0, 0] },
        { kind: 'script', position: [0, 0, 0] },
        { kind: 'light', light: 'point', position: [0, 0, 0], intensity: 1000 },
    ])('rejects invalid model data before mutation: %j', object => {
        expect(() => parseSmartBuildScene(JSON.stringify({ ...fixture(), objects: [object] }), base)).toThrow();
    });
    it('rejects truncated JSON, excessive object counts and degenerate camera', () => {
        expect(() => parseSmartBuildScene('{"objects":[', base)).toThrow();
        expect(() => parseSmartBuildScene(JSON.stringify({ ...fixture(), objects: Array(81).fill(fixture().objects[0]) }), base)).toThrow();
        expect(() => parseSmartBuildScene(JSON.stringify({ ...fixture(), camera: { position: [0, 0, 0], lookAt: [0, 0, 0] } }), base)).toThrow();
    });
});
