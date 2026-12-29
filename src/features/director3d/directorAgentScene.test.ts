import { describe, expect, it } from 'vitest';
import { applyDirectorAgentOps, defaultDirectorScene, summarizeDirectorScene } from './directorAgentScene';

describe('applyDirectorAgentOps', () => {
    it('adds objects, keeps shots in sync with cameras and reports created ids', () => {
        const { scene, createdIds } = applyDirectorAgentOps(defaultDirectorScene(), [
            { op: 'add_character', name: '主角', position: [1, 0, 2], pose: 'wave' },
            { op: 'add_camera', position: [0, 1.6, 6], lookAt: [1, 1, 2], fov: 35 },
            { op: 'set_aspect_ratio', aspectRatio: '16:9' },
        ]);
        expect(createdIds).toHaveLength(2);
        const summary = summarizeDirectorScene(scene);
        expect(summary.aspectRatio).toBe('16:9');
        expect(summary.objects.find((o) => o.id === createdIds[0])).toMatchObject({ kind: 'character', name: '主角', pose: 'wave', position: [1, 0, 2] });
        expect(summary.objects.find((o) => o.id === createdIds[1])).toMatchObject({ kind: 'camera', fov: 35, lookAt: [1, 1, 2] });
        const cameras = scene.objects.filter((o) => o.kind === 'camera').map((o) => o.id);
        expect(scene.shots?.map((shot) => shot.cameraId)).toEqual(cameras);
    });

    it('updates and deletes by id and drops keyframes of deleted objects', () => {
        const base = defaultDirectorScene();
        const character = base.objects.find((o) => o.kind === 'character')!;
        const withKey = { ...base, timeline: { ...base.timeline!, objectKeyframes: [{ id: 'k', frame: 0, objectId: character.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }] } } as typeof base;
        const moved = applyDirectorAgentOps(withKey, [{ op: 'update_object', id: character.id, position: [3, 0, 0] }]).scene;
        expect(moved.objects.find((o) => o.id === character.id)?.position).toEqual([3, 0, 0]);
        const removed = applyDirectorAgentOps(moved, [{ op: 'delete_object', id: character.id }]).scene;
        expect(removed.objects.some((o) => o.id === character.id)).toBe(false);
        expect(removed.timeline?.objectKeyframes).toEqual([]);
    });

    it('rejects the whole edit when any op is invalid', () => {
        const base = defaultDirectorScene();
        expect(() => applyDirectorAgentOps(base, [{ op: 'add_character' }, { op: 'add_prop', prop: 'spaceship' }])).toThrow(/ops\[1\]/);
        expect(() => applyDirectorAgentOps(base, [{ op: 'add_camera', fov: 500 }])).toThrow(/fov/);
        expect(() => applyDirectorAgentOps(base, [{ op: 'update_object', id: 'missing' }])).toThrow(/not found/);
        expect(() => applyDirectorAgentOps(base, [])).toThrow(/required/);
    });
});
