import { describe, expect, it } from 'vitest';
import { defaultDirectorScene } from '../director3d/directorAgentScene';
import { applyPrevisAgentReply, buildPrevisSceneContext, defaultPrevisScene, extractPrevisJson, shotsEndSeconds } from './previsAgentProtocol';

const base = () => defaultDirectorScene();

describe('previs agent protocol', () => {
    it('reads JSON wrapped in a code fence with surrounding text', () => {
        expect(extractPrevisJson('好的：\n```json\n{"reply":"ok"}\n```')).toEqual({ reply: 'ok' });
        expect(() => extractPrevisJson('没有 JSON')).toThrow('JSON');
    });

    it('applies ops with $N references, motions and a camera plan as one batch', () => {
        const scene = base();
        const result = applyPrevisAgentReply(JSON.stringify({
            reply: '放了一个主角并让他走到桌边',
            ops: [
                { op: 'add_character', name: '主角', position: [0, 0, 0] },
                { op: 'add_prop', prop: 'table', position: [3, 0, 0] },
                { op: 'update_object', id: '$0', pose: 'walk' },
            ],
            motions: [
                { kind: 'move', targetId: '$0', points: [[0, 0, 0], [2.4, 0, 0]], startSeconds: 0, durationSeconds: 4 },
                { kind: 'anim', targetId: '$0', animationId: 'victory', startSeconds: 4, durationSeconds: 3 },
            ],
            cameraPlans: [{ name: '跟拍', position: [5, 1.6, 6], lookAt: [1, 1, 0], fov: 40, segments: [{ kind: 'dolly_in', durationSeconds: 4 }] }],
        }), scene);
        const [hero, table] = result.createdIds;
        expect(result.scene.objects.find(o => o.id === hero)).toMatchObject({ kind: 'character', name: '主角', pose: 'walk' });
        expect(result.scene.objects.some(o => o.id === table && o.kind === 'prop')).toBe(true);
        expect(result.scene.timeline?.objectKeyframes?.some(k => k.objectId === hero)).toBe(true);
        expect(result.scene.timeline?.characterAnimationClips).toEqual([expect.objectContaining({ objectId: hero, animationId: 'victory', startFrame: 96 })]);
        expect(result.applied).toEqual({ ops: 3, motions: 2, shots: 1 });
        expect(result.scene.objects.find(o => o.kind === 'camera' && o.name === '跟拍')).toBeTruthy();
        // 原场景对象未被修改
        expect(scene.objects.some(o => o.id === hero)).toBe(false);
    });

    it('adds a starting camera when a reset leaves the scene without one', () => {
        const scene = { ...base(), objects: base().objects.filter(o => o.kind !== 'camera') };
        const result = applyPrevisAgentReply(JSON.stringify({
            reply: '三个镜头',
            ops: [{ op: 'add_character', name: '左' }, { op: 'add_character', name: '右', position: [2, 0, 0] }],
            cameraPlans: [
                { name: '全景', position: [0, 2, 8], lookAt: [1, 1, 0], segments: [{ kind: 'hold', durationSeconds: 3 }] },
                { name: '左过肩', position: [3, 1.5, 1.5], lookAt: [0, 1.4, 0], segments: [{ kind: 'hold', durationSeconds: 3 }] },
            ],
        }), scene);
        expect(result.applied.shots).toBe(2);
        expect(result.scene.objects.filter(o => o.kind === 'camera').map(o => o.name)).toEqual(expect.arrayContaining(['全景', '左过肩']));
        expect(shotsEndSeconds(result.scene)).toBeCloseTo(6, 1);
    });

    it('replaces the unkeyed default camera instead of leaving a second one', () => {
        const scene = base();
        expect(scene.objects.filter(o => o.kind === 'camera')).toHaveLength(1);
        const result = applyPrevisAgentReply(JSON.stringify({
            cameraPlans: [{ name: '360环绕', position: [4, 1.6, 0], lookAt: [0, 1, 0], segments: [{ kind: 'orbit', degrees: 360, durationSeconds: 10 }] }],
        }), scene);
        const cameras = result.scene.objects.filter(o => o.kind === 'camera');
        expect(cameras.map(c => c.name)).toEqual(['360环绕']);
        expect(result.scene.shots?.map(s => s.cameraId)).toEqual([cameras[0].id]);
        // 第二次编排时，已有运镜的机位保留。
        const next = applyPrevisAgentReply(JSON.stringify({
            cameraPlans: [{ name: '特写', position: [1, 1.4, 1], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 2 }] }],
        }), result.scene);
        expect(next.scene.objects.filter(o => o.kind === 'camera').map(c => c.name)).toEqual(expect.arrayContaining(['360环绕', '特写']));
    });

    it('resolves $N by op position when reset and updates take slots', () => {
        const result = applyPrevisAgentReply(JSON.stringify({
            ops: [
                { op: 'reset' },
                { op: 'add_prop', prop: 'table', position: [0, 0, 0] },
                { op: 'add_prop', prop: 'chair', position: [0, 0, -0.8] },
                { op: 'update_object', id: '$1', rotation: [0, 0, 0] },
                { op: 'add_character', name: '甲' },
                { op: 'sit', id: '$4', seatId: '$2' },
            ],
            motions: [{ kind: 'anim', targetId: '$4', animationId: 'victory', startSeconds: 0, durationSeconds: 2 }],
        }), base());
        const person = result.scene.objects.find(o => o.name === '甲')!;
        expect(person).toMatchObject({ kind: 'character', pose: 'sit' });
        expect(result.scene.timeline?.characterAnimationClips?.[0]).toMatchObject({ objectId: person.id });
        expect(() => applyPrevisAgentReply(JSON.stringify({ ops: [{ op: 'reset' }, { op: 'update_object', id: '$9' }] }), base())).toThrow('$9');
    });

    it('starts and resets previs scenes with a camera but no character', () => {
        expect(defaultPrevisScene().objects.map(o => o.kind)).toEqual(['camera']);
        const result = applyPrevisAgentReply(JSON.stringify({ ops: [{ op: 'reset' }, { op: 'add_character', name: '甲' }] }), base());
        expect(result.scene.objects.filter(o => o.kind === 'character').map(o => o.name)).toEqual(['甲']);
    });

    it('maps prop synonyms to catalog kinds and boxes unknown props instead of failing', () => {
        const result = applyPrevisAgentReply(JSON.stringify({
            reply: '咖啡馆',
            ops: [
                { op: 'add_prop', prop: 'square_table', position: [0, 0, 0] },
                { op: 'add_prop', prop: 'potted_plant', position: [2, 0, 0] },
                { op: 'add_prop', prop: 'stool', position: [1, 0, 0] },
                { op: 'add_prop', prop: '窗户', position: [0, 0, -2] },
                { op: 'add_prop', prop: 'coffee_cup', position: [0, 0.8, 0] },
                { op: 'add_prop', prop: 'table', modelId: 'potted-plant', position: [3, 0, 0] },
            ],
        }), base());
        const added = result.createdIds.map(id => result.scene.objects.find(o => o.id === id)!);
        expect(added.map(o => o.kind === 'prop' ? o.prop : o.kind)).toEqual(['table', 'plant', 'chair', 'window', 'geometry', 'table']);
        expect(added[1]).toMatchObject({ modelId: 'potted-plant' });
        expect(added[5]).not.toMatchObject({ modelId: 'potted-plant' });
        expect(result.substitutions).toEqual(expect.arrayContaining(['coffee_cup→方块占位']));
    });

    it('seats characters on measured seat heights facing the way the seat faces', () => {
        const result = applyPrevisAgentReply(JSON.stringify({
            reply: '对坐',
            ops: [
                { op: 'add_prop', prop: 'table', position: [0, 0, 0] },
                { op: 'add_prop', prop: 'chair', position: [0, 0, -0.8], rotation: [0, 0, 0] },
                { op: 'add_prop', prop: 'chair', position: [0, 0, 0.8], rotation: [0, 180, 0] },
                { op: 'add_character', name: '左' },
                { op: 'add_character', name: '右' },
                { op: 'sit', id: '$3', seatId: '$1' },
                { op: 'sit', id: '$4', seatId: '$2' },
            ],
        }), base());
        const [, , , left, right] = result.createdIds.map(id => result.scene.objects.find(o => o.id === id)!);
        expect(left).toMatchObject({ pose: 'sit', rotation: [0, 0, 0] });
        // 椅面 0.47 - 坐姿臀高 0.417
        expect(left.position[1]).toBeCloseTo(0.053, 3);
        expect(left.position[2]).toBeCloseTo(-0.8 + 0.02 + 0.131, 3);
        expect(right.rotation[1]).toBe(180);
        expect(right.position[2]).toBeCloseTo(0.8 - 0.02 - 0.131, 3);
        expect(() => applyPrevisAgentReply(JSON.stringify({ ops: [{ op: 'add_character' }, { op: 'sit', id: '$0', seatId: '$0' }] }), base())).toThrow('seatId');
    });

    it('snaps a sitting character near a seat onto it', () => {
        const result = applyPrevisAgentReply(JSON.stringify({
            reply: '坐下',
            ops: [
                { op: 'add_prop', prop: 'sofa', position: [2, 0, 0], rotation: [0, 90, 0] },
                { op: 'add_character', name: '甲', pose: 'sit', position: [2.3, 0.4, 0.2] },
            ],
        }), base());
        const person = result.scene.objects.find(o => o.id === result.createdIds[1])!;
        expect(person.rotation[1]).toBe(90);
        expect(person.position[1]).toBeCloseTo(0.44 - 0.417, 3);
        expect(result.substitutions.some(note => note.includes('坐到'))).toBe(true);
    });

    it('rejects the whole batch when one step is invalid', () => {
        const scene = base();
        expect(() => applyPrevisAgentReply(JSON.stringify({
            ops: [{ op: 'add_character' }, { op: 'add_geometry', geometry: 'spaceship' }],
        }), scene)).toThrow('ops[1]');
        expect(() => applyPrevisAgentReply(JSON.stringify({
            ops: [{ op: 'add_geometry', geometry: 'box' }],
            motions: [{ kind: 'anim', targetId: '$0', animationId: 'victory' }],
        }), scene)).toThrow('角色');
        expect(() => applyPrevisAgentReply(JSON.stringify({ ops: [{ op: 'update_object', id: '$3' }] }), scene)).toThrow('$3');
    });

    it('chains new shots after existing ones', () => {
        const first = applyPrevisAgentReply(JSON.stringify({
            cameraPlans: [{ name: 'A', position: [6, 2, 6], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 3 }] }],
        }), base()).scene;
        expect(shotsEndSeconds(first)).toBeCloseTo(3, 1);
        const second = applyPrevisAgentReply(JSON.stringify({
            cameraPlans: [{ name: 'B', position: [-6, 2, 6], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 2 }] }],
        }), first).scene;
        const b = second.objects.find(o => o.name === 'B')!;
        expect(b.inFrame).toBe(72);
        expect(shotsEndSeconds(second)).toBeCloseTo(5, 1);
    });

    it('keeps the injected scene context under the budget and flags truncation', () => {
        const scene = applyPrevisAgentReply(JSON.stringify({
            ops: Array.from({ length: 60 }, (_, i) => ({ op: 'add_geometry', geometry: 'box', name: `块${i}`, position: [i, 0.5, 0] })),
        }), base()).scene;
        const context = buildPrevisSceneContext(scene, 3000);
        expect(context.length).toBeLessThanOrEqual(3000);
        expect(JSON.parse(context)).toMatchObject({ objectsTruncated: true });
    });
});
