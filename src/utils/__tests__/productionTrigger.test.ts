import { describe, expect, it } from 'vitest';
import {
    createScheduleTrigger,
    createWatchFolderTrigger,
    changedFolderWatchFiles,
    classifyProductionTriggerFile,
    folderWatchFingerprint,
    mergePendingTriggerFiles,
    normalizeProductionTriggerState,
    productionTriggerNextRunAt,
    productionTriggerRunStatusLabel,
    shouldFireSchedule,
    shouldFireWatchFolder,
} from '../productionTrigger';

describe('production triggers', () => {
    it('does not persist cost fields and waits for the first schedule interval', () => {
        const trigger = createScheduleTrigger({ recipeId: 'recipe-1', everyMinutes: 15 }, 1_000);
        expect(JSON.stringify(trigger)).not.toMatch(/maxCost|token/i);
        expect(shouldFireSchedule(trigger, 1_000 + 14 * 60_000)).toBe(false);
        expect(shouldFireSchedule(trigger, 1_000 + 15 * 60_000)).toBe(true);
        expect(productionTriggerNextRunAt(trigger)).toBe(1_000 + 15 * 60_000);
    });

    it('normalizes the latest desktop result for the automatic-run panel', () => {
        const state = normalizeProductionTriggerState({
            items: [{
                id: 'schedule-1',
                kind: 'schedule',
                recipeId: 'recipe-1',
                lastRunStatus: 'success',
                lastStartedAt: 2_000,
                lastCompletedAt: 3_000,
                lastFireKey: 'manual:schedule-1:one',
            }],
        }, 1_000);
        expect(state.items[0]).toMatchObject({
            lastRunStatus: 'success',
            lastStartedAt: 2_000,
            lastCompletedAt: 3_000,
            lastFireKey: 'manual:schedule-1:one',
        });
        expect(productionTriggerRunStatusLabel(state.items[0].lastRunStatus)).toBe('最近成功');
    });

    it('baselines a folder watch before firing on later changes', () => {
        const trigger = createWatchFolderTrigger({
            recipeId: 'recipe-1',
            folderPath: 'D:/refs',
        });
        const first = folderWatchFingerprint([
            { name: 'a.png', kind: 'file' },
            { name: 'b.png', kind: 'file' },
        ]);
        expect(shouldFireWatchFolder(trigger, first)).toEqual({ fire: false, baseline: true });
        const armed = { ...trigger, lastFingerprint: first };
        expect(shouldFireWatchFolder(armed, first)).toEqual({ fire: false, baseline: false });
        expect(shouldFireWatchFolder(armed, folderWatchFingerprint([
            { name: 'a.png', kind: 'file' },
            { name: 'c.png', kind: 'file' },
        ]))).toEqual({ fire: true, baseline: false });
    });

    it('keeps failure notify on by default', () => {
        expect(normalizeProductionTriggerState(null).notifyOnFailure).toBe(true);
        expect(normalizeProductionTriggerState({ notifyOnFailure: false, items: [] }).notifyOnFailure).toBe(false);
    });

    it('detects supported file types and only queues additions or content changes', () => {
        expect(classifyProductionTriggerFile('角色.PNG')).toBe('image');
        expect(classifyProductionTriggerFile('成片.mp4')).toBe('video');
        expect(classifyProductionTriggerFile('旁白.wav')).toBe('audio');
        expect(classifyProductionTriggerFile('脚本.md')).toBe('text');
        expect(classifyProductionTriggerFile('archive.zip')).toBeNull();

        const before = folderWatchFingerprint([
            { name: 'a.png', kind: 'file', size: 10, modifiedAt: 100 },
        ]);
        expect(changedFolderWatchFiles(before, [
            { name: 'a.png', kind: 'image', size: 10, modifiedAt: 100 },
            { name: 'b.png', kind: 'image', size: 20, modifiedAt: 200 },
        ]).map((file) => file.name)).toEqual(['b.png']);
        expect(changedFolderWatchFiles(before, [
            { name: 'a.png', kind: 'image', size: 11, modifiedAt: 101 },
        ]).map((file) => file.name)).toEqual(['a.png']);
    });

    it('keeps queued files while busy, replaces newer metadata, and drops deleted files', () => {
        const merged = mergePendingTriggerFiles(
            [{ name: 'a.png', kind: 'image', size: 10 }],
            [
                { name: 'a.png', kind: 'image', size: 12 },
                { name: 'b.mp4', kind: 'video', size: 30 },
            ],
            ['a.png', 'b.mp4'],
        );
        expect(merged).toEqual([
            { name: 'a.png', kind: 'image', size: 12 },
            { name: 'b.mp4', kind: 'video', size: 30 },
        ]);
        expect(mergePendingTriggerFiles(merged, [], ['b.mp4'])).toEqual([
            { name: 'b.mp4', kind: 'video', size: 30 },
        ]);
    });
});
