import { describe, expect, it } from 'vitest';
import { TaskRuntimeStore } from '../../../stores/taskRuntimeStore';
import type { HistoryItem } from '../../../types';
import { desktopPetImageGenInstructions, desktopPetInstructions, isDesktopPetChatTarget, isDesktopPetImageGenRequest, isDesktopPetUiTarget } from '../desktopPetChatStore';
import { clampChimeInterval, getDesktopPetSettings, setDesktopPetSettings } from '../desktopPetStore';
import { CARE_REMINDERS, chimeDue, hourlyPetText, setDesktopPetOverlayMounted, shouldHideCanvasToastsForPet } from '../desktopPetNotifications';
import { clampPetPos, petComposerTop } from '../desktopPetRuntime';

describe('desktop pet companion', () => {
    it('reports each real terminal transition, including parallel tasks on one node, without replaying history', () => {
        const store = new TaskRuntimeStore();
        const settled: string[] = [];
        const unsubscribe = store.subscribeTerminal((task) => settled.push(`${task.taskId}:${task.status}`));
        const sync = (id: string, status: HistoryItem['status']) => store.syncHistoryItem({ id, status, sourceNodeId: 'same-node', type: 'image' } as HistoryItem);
        sync('old', 'completed');
        sync('first', 'generating'); sync('second', 'generating');
        sync('second', 'completed'); sync('second', 'completed');
        expect(store.hasActiveGeneratingTasks()).toBe(true);
        sync('first', 'failed');
        expect(settled).toEqual(['second:completed', 'first:failed']);
        sync('first', 'generating'); sync('first', 'completed');
        expect(settled).toHaveLength(3);
        unsubscribe();
        sync('third', 'generating'); sync('third', 'completed');
        expect(settled).toHaveLength(3);
    });

    it('persists bounded personality and independent notification controls', () => {
        const original = getDesktopPetSettings();
        try {
            const next = setDesktopPetSettings({ personality: 'a'.repeat(3000), notifyAgent: false, speakReplies: true, hourlyChime: true, chimeIntervalMinutes: 15 });
            expect(next.personality).toHaveLength(2000);
            expect(next.notifyAgent).toBe(false);
            expect(next.speakReplies).toBe(true);
            expect(next.hourlyChime).toBe(true);
            expect(next.chimeIntervalMinutes).toBe(15);
            expect(desktopPetInstructions('简洁')).toContain('简洁');
            expect(desktopPetInstructions('简洁')).toContain('不能代替用户请求');
            expect(isDesktopPetImageGenRequest('帮我生成一张图片：一只猫')).toBe(true);
            expect(isDesktopPetImageGenRequest('今天天气怎么样')).toBe(false);
            expect(desktopPetImageGenInstructions()).toContain('不要阅读');
            expect(desktopPetImageGenInstructions()).toContain('gen_image');
        } finally { setDesktopPetSettings(original); }
    });

    it('hides duplicate canvas toasts while the pet is announcing them', () => {
        const original = getDesktopPetSettings();
        try {
            setDesktopPetOverlayMounted(true);
            setDesktopPetSettings({ enabled: true, notifyCanvas: true, linkMode: 'all' });
            expect(shouldHideCanvasToastsForPet()).toBe(true);
            setDesktopPetSettings({ notifyCanvas: false });
            expect(shouldHideCanvasToastsForPet()).toBe(false);
        } finally {
            setDesktopPetOverlayMounted(false);
            setDesktopPetSettings(original);
        }
    });

    it('picks a care reminder on interval and keeps the composer visible at both edges', () => {
        expect(CARE_REMINDERS.some((text) => /走动|喝/.test(text))).toBe(true);
        expect(CARE_REMINDERS).toContain(hourlyPetText());
        expect(clampChimeInterval(0)).toBe(1);
        expect(clampChimeInterval(300)).toBe(240);
        expect(chimeDue(59 * 60 * 1000, 60)).toBe(false);
        expect(chimeDue(60 * 60 * 1000, 60)).toBe(true);
        expect(clampPetPos(-100, 1000, 96, 96, 800, 600, 0)).toEqual({ x: 0, y: 504 });
        expect(clampPetPos(1000, -100, 96, 96, 800, 600, 0)).toEqual({ x: 704, y: 0 });
        expect(petComposerTop(504, 96, 600)).toBe(456);
        expect(petComposerTop(0, 96, 600)).toBe(104);
        expect(isDesktopPetUiTarget(null)).toBe(false);
        expect(isDesktopPetChatTarget(null)).toBe(false);
    });
});
