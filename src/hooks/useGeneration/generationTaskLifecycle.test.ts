import { describe, expect, it } from 'vitest';
import {
    armGenerationCreateWatchdog,
    beginLiveGenerationPoll,
    bumpNodeGenerationEpoch,
    clearGenerationCreateWatchdog,
    endLiveGenerationPoll,
    hasLiveGenerationPoll,
    isGenerationSessionAlive,
    clearPollingCancelledForNode,
    isCurrentNodeGenerationEpoch,
    isPollingCancelledForNode,
    isStaleGenerationTask,
    markPollingCancelledForNode,
    recordTaskGenerationEpoch,
    releaseTaskGenerationEpoch,
} from './generationTaskLifecycle';

describe('生成任务生命周期', () => {
    it('隔离取消、轮询占用和乱序任务 epoch', () => {
        const suffix = `${Date.now()}-${Math.random()}`;
        const nodeId = `node-${suffix}`;
        const firstTaskId = `task-first-${suffix}`;
        const secondTaskId = `task-second-${suffix}`;

        markPollingCancelledForNode(nodeId);
        expect(isPollingCancelledForNode(nodeId)).toBe(true);
        clearPollingCancelledForNode(nodeId);
        expect(isPollingCancelledForNode(nodeId)).toBe(false);

        const firstEpoch = bumpNodeGenerationEpoch(nodeId);
        recordTaskGenerationEpoch(firstTaskId, firstEpoch);
        expect(isStaleGenerationTask(nodeId, firstTaskId)).toBe(false);
        const secondEpoch = bumpNodeGenerationEpoch(nodeId);
        recordTaskGenerationEpoch(secondTaskId, secondEpoch);
        expect(isCurrentNodeGenerationEpoch(nodeId, secondEpoch)).toBe(true);
        expect(isStaleGenerationTask(nodeId, firstTaskId)).toBe(true);
        expect(isStaleGenerationTask(nodeId, secondTaskId)).toBe(false);
        releaseTaskGenerationEpoch(firstTaskId);
        releaseTaskGenerationEpoch(secondTaskId);
    });

    it('tracks live polls and create watchdogs as a live generation session', () => {
        const taskId = `watchdog-${Date.now()}-${Math.random()}`;
        expect(isGenerationSessionAlive(taskId)).toBe(false);
        armGenerationCreateWatchdog(taskId, () => {});
        expect(isGenerationSessionAlive(taskId)).toBe(true);
        beginLiveGenerationPoll(taskId);
        expect(hasLiveGenerationPoll(taskId)).toBe(true);
        expect(isGenerationSessionAlive(taskId)).toBe(true);
        endLiveGenerationPoll(taskId);
        clearGenerationCreateWatchdog(taskId);
        expect(isGenerationSessionAlive(taskId)).toBe(false);
    });
});
