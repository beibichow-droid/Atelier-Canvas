import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import {
    getTaskSoundSettings, normalizeTaskSoundSettings, reloadTaskSoundSettings, startTaskCompletionSound,
    TASK_SOUND_BATCH_MS, TASK_SOUND_DEFAULTS, TASK_SOUND_MIN_INTERVAL_MS, updateTaskSoundSettings,
} from '../taskCompletionSound';

const item = (id: string, status: HistoryItem['status'] = 'generating') => ({
    id, status, type: 'image', url: '', prompt: '', time: '', timestamp: 1, sourceNodeId: id,
} as HistoryItem);
const finish = (id: string, status: HistoryItem['status'] = 'completed') => {
    taskRuntimeStore.syncHistoryItem(item(id));
    taskRuntimeStore.syncHistoryItem(item(id, status));
};

let play: ReturnType<typeof vi.fn>;
let stop: () => void;

beforeEach(() => {
    vi.useFakeTimers();
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    });
    reloadTaskSoundSettings();
    taskRuntimeStore.reset();
    play = vi.fn();
    stop = startTaskCompletionSound(play);
});
afterEach(() => { stop(); taskRuntimeStore.reset(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('defaults off with the crystal tone and persists changes', () => {
    expect(getTaskSoundSettings()).toEqual(TASK_SOUND_DEFAULTS);
    updateTaskSoundSettings({ enabled: true, preset: 'chime', volume: 30 });
    reloadTaskSoundSettings();
    expect(getTaskSoundSettings()).toMatchObject({ enabled: true, preset: 'chime', volume: 30 });
});

it('normalizes bad input and falls back when custom audio is missing', () => {
    expect(normalizeTaskSoundSettings({ preset: 'nope', volume: 400 })).toMatchObject({ preset: 'crystal', volume: 100 });
    expect(normalizeTaskSoundSettings({ preset: 'custom', customDataUrl: '' }).preset).toBe('crystal');
    expect(normalizeTaskSoundSettings({ preset: 'custom', customDataUrl: 'data:text/html,x' }).customDataUrl).toBe('');
    expect(normalizeTaskSoundSettings({ preset: 'custom', customDataUrl: 'data:audio/wav;base64,AA', customName: 'a.wav' }))
        .toMatchObject({ preset: 'custom', customName: 'a.wav' });
});

it('stays silent while disabled', () => {
    finish('a');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS * 2);
    expect(play).not.toHaveBeenCalled();
});

it('merges a batch of completions into one sound and throttles the next one', () => {
    updateTaskSoundSettings({ enabled: true });
    finish('a'); finish('b'); finish('c');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('success');

    finish('d');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(TASK_SOUND_MIN_INTERVAL_MS);
    finish('e');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).toHaveBeenCalledTimes(2);
});

it('plays the failure tone only when enabled, and success wins in a mixed batch', () => {
    updateTaskSoundSettings({ enabled: true });
    finish('x', 'failed');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).not.toHaveBeenCalled();

    updateTaskSoundSettings({ playOnFailure: true });
    finish('y', 'failed');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).toHaveBeenLastCalledWith('failure');

    vi.advanceTimersByTime(TASK_SOUND_MIN_INTERVAL_MS);
    finish('z', 'failed'); finish('w');
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).toHaveBeenLastCalledWith('success');
});

it('ignores items that never ran in this session', () => {
    updateTaskSoundSettings({ enabled: true });
    taskRuntimeStore.syncHistoryItem(item('old', 'completed'));
    vi.advanceTimersByTime(TASK_SOUND_BATCH_MS);
    expect(play).not.toHaveBeenCalled();
});
