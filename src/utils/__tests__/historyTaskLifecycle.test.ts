import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import {
  ABANDONED_CREATE_GENERATING_MS,
  ABANDONED_ORPHAN_POLL_GENERATING_MS,
  capInFlightGenerationProgress,
  failAbandonedGeneratingHistoryItem,
  formatHistoryDurationMs,
  isAbandonedGeneratingHistoryItem,
  isAuxDownstreamHistoryItem,
  isHistoryItemActivelyGenerating,
  isHistoryItemStaleGenerating,
  isHistoryTaskPollingTerminal,
  markHistoryTaskPollingTerminal,
  resolveHistoryCompletionDurationMs,
  resolveHistoryRuntimeNodeId,
  unmarkHistoryTaskPollingTerminal,
} from '../historyTaskLifecycle';

const historyItem = (patch: Partial<HistoryItem>): HistoryItem => ({
  id: 'task-stale-generating',
  type: 'image',
  status: 'generating',
  progress: 0,
  ...patch,
} as HistoryItem);

describe('history task lifecycle', () => {
  it('does not stop polling for an empty generating item at 100%', () => {
    expect(isHistoryItemStaleGenerating(historyItem({ progress: 100 }))).toBe(false);
  });

  it('stops video generating animation once a poster is on the history item', () => {
    expect(isHistoryItemActivelyGenerating(historyItem({
      type: 'video',
      status: 'generating',
      progress: 80,
      videoPosterUrl: 'https://cdn.example.com/thumbnails/shot.webp',
    }))).toBe(false);
  });

  it('stops image generating animation once a thumbnail is on the history item', () => {
    expect(isHistoryItemActivelyGenerating(historyItem({
      type: 'image',
      status: 'generating',
      progress: 80,
      thumbnailUrl: 'https://cdn.example.com/thumbnails/poster.webp',
    }))).toBe(false);
  });

  it('heals generating history only after a displayable result exists', () => {
    expect(isHistoryItemStaleGenerating(historyItem({
      progress: 100,
      url: 'https://cdn.example.com/result.png',
    }))).toBe(true);
  });

    it('can release a premature terminal polling marker', () => {
        const taskId = 'task-retry-after-commit-error';
        markHistoryTaskPollingTerminal(taskId);
        expect(isHistoryTaskPollingTerminal(taskId)).toBe(true);
        unmarkHistoryTaskPollingTerminal(taskId);
        expect(isHistoryTaskPollingTerminal(taskId)).toBe(false);
    });
});

describe('resolveHistoryCompletionDurationMs', () => {
    it('uses startTime when Fal pollStartedAt was captured after the task already finished', () => {
        const finishedAt = 1_700_000_045_000;
        const item = historyItem({
            startTime: 1_700_000_000_000,
            durationMs: 1,
        });
        expect(resolveHistoryCompletionDurationMs(item, finishedAt, 11)).toBe(45_000);
        expect(formatHistoryDurationMs(45_000)).toBe('45.0s');
    });

    it('keeps a plausible frozen durationMs', () => {
        const finishedAt = 1_700_000_045_000;
        const item = historyItem({
            startTime: 1_700_000_000_000,
            durationMs: 26_400,
        });
        expect(resolveHistoryCompletionDurationMs(item, finishedAt, 1)).toBe(26_400);
    });

    it('falls back to poll elapsed when startTime is missing', () => {
        expect(resolveHistoryCompletionDurationMs(historyItem({}), 1_700_000_010_000, 8_200)).toBe(8_200);
    });
});

describe('aux downstream generation history', () => {
    it('binds expand/erase runtime to the downstream result node', () => {
        const item = historyItem({
            prompt: '智能扩图',
            sourceNodeId: 'source-image',
            targetPreviewId: 'expand-result',
        });
        expect(isAuxDownstreamHistoryItem(item)).toBe(true);
        expect(resolveHistoryRuntimeNodeId(item)).toBe('expand-result');
        expect(resolveHistoryRuntimeNodeId(historyItem({ sourceNodeId: 'paint-1' }))).toBe('paint-1');
    });

    it('fails create-hang generating history after the submit watchdog window', () => {
        const now = 1_700_000_400_000;
        const stuck = historyItem({
            progress: 88,
            startTime: now - ABANDONED_CREATE_GENERATING_MS,
        });
        expect(isAbandonedGeneratingHistoryItem(stuck, { now })).toBe(true);
        expect(failAbandonedGeneratingHistoryItem(stuck, now).status).toBe('failed');
        expect(isAbandonedGeneratingHistoryItem(stuck, { now, sessionAlive: true })).toBe(false);
    });

    it('does not fail a live poll that still has a remote task id', () => {
        const now = 1_700_000_400_000;
        const polling = historyItem({
            progress: 88,
            remoteTaskId: 'remote-1',
            startTime: now - ABANDONED_CREATE_GENERATING_MS,
        });
        expect(isAbandonedGeneratingHistoryItem(polling, { now })).toBe(false);
        expect(
            isAbandonedGeneratingHistoryItem(polling, {
                now: now + ABANDONED_ORPHAN_POLL_GENERATING_MS,
            }),
        ).toBe(true);
    });

    it('does not abandon a long video between the final poll and publishing its result', () => {
        const now = 1_700_000_400_000;
        const item = historyItem({ id: 'happywan-35s', type: 'video', remoteTaskId: 'remote-video',
            startTime: now - ABANDONED_ORPHAN_POLL_GENERATING_MS });
        markHistoryTaskPollingTerminal(item.id);
        try {
            expect(failAbandonedGeneratingHistoryItem(item, now)).toBe(item);
        } finally {
            unmarkHistoryTaskPollingTerminal(item.id);
        }
        expect(isAbandonedGeneratingHistoryItem(item, { now })).toBe(true);
    });

    it('caps in-flight progress below 100 until the task completes', () => {
        expect(capInFlightGenerationProgress(100)).toBe(99);
        expect(capInFlightGenerationProgress(42.6)).toBe(43);
        expect(capInFlightGenerationProgress(-4)).toBe(0);
    });
    it('leaves a Harness remote job to its independent background host after reload', () => {
        const now = 1_700_000_400_000;
        const item = historyItem({ type: 'video', remoteTaskId: 'original-remote', startTime: now - ABANDONED_ORPHAN_POLL_GENERATING_MS,
            harnessImage: { scope: 'bot-video', requestId: 'request', messageId: 'reply', modelId: 'jimeng-cli-seedance2.5', phase: 'running' } });
        expect(failAbandonedGeneratingHistoryItem(item, now)).toBe(item);
        expect(failAbandonedGeneratingHistoryItem({ ...item, remoteTaskId: undefined }, now).status).toBe('failed');
    });
});
