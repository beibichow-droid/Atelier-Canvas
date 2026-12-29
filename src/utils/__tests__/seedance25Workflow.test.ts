import { expect, it } from 'vitest';
import { assertSeedance25WorkflowInputs, resolveSeedance25WorkflowMode, seedance25WorkflowConstraints, seedance25WorkflowPrompt } from '../seedance25Workflow';
import { parseSeedanceVideoTaskPoll } from '../seedancePoll';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

it('defaults existing references to safe auto and respects explicit generation and legacy frames', () => {
    expect(resolveSeedance25WorkflowMode({})).toBe('auto');
    expect(resolveSeedance25WorkflowMode({ veoFramesMode: true })).toBe('frames');
    expect(resolveSeedance25WorkflowMode({ seedance25WorkflowMode: 'reference' })).toBe('reference');
    expect(seedance25WorkflowConstraints('auto', true)).toEqual({ inheritRatio: true, inheritDuration: true });
    expect(seedance25WorkflowConstraints('reference', true)).toEqual({ inheritRatio: false, inheritDuration: false });
    expect(seedance25WorkflowConstraints('extend', true)).toEqual({ inheritRatio: true, inheritDuration: false });
});

it('uses the same adaptive controls for video-port inputs and explains asynchronous editing errors', () => {
    const controls = resolveVideoToolbarParamOptions('seedance-2.5-sdols', { duration: '30s' }, { hasReferenceVideo: true });
    expect(controls.showDurationSection).toBe(false);
    expect(controls.showRatioSection).toBe(false);
    const failed = parseSeedanceVideoTaskPoll({ status: 'failed', error: {
        code: '1007', message: 'Based on your prompt, the model classified this as video editing rather than normal generation.',
    } });
    expect(failed.terminal).toBe('failed');
    expect(failed.errorMsg).toContain('视频编辑');
    expect(failed.errorMsg).toContain('4–30');
    expect(parseSeedanceVideoTaskPoll({ status: 'failed', error: { code: 'InvalidParameter.TaskTypeMismatch', message: 'wrong intent' } }).errorMsg)
        .toContain('任务类型与提示词意图不一致');
});

it('allows audio-only references and rejects excess inputs rather than dropping them', () => {
    expect(() => assertSeedance25WorkflowInputs('reference', { images: 0, videos: 0, audios: 10 })).not.toThrow();
    expect(() => assertSeedance25WorkflowInputs('reference', { images: 30, videos: 10, audios: 10 })).not.toThrow();
    expect(() => assertSeedance25WorkflowInputs('reference', { images: 31, videos: 0, audios: 0 })).toThrow(/30/);
    expect(() => assertSeedance25WorkflowInputs('edit', { images: 1, videos: 0, audios: 0 })).toThrow(/至少一条参考视频/);
    expect(() => assertSeedance25WorkflowInputs('frames', { images: 2, videos: 1, audios: 0 })).toThrow(/不能混入/);
    expect(seedance25WorkflowPrompt('替换角色', 'edit')).toBe('编辑视频：替换角色');
    expect(() => seedance25WorkflowPrompt('', 'extend')).toThrow(/请输入/);
});
