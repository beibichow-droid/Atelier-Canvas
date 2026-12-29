import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, DELETED_MODEL_IDS, getDurationsForModel, getResolutionsForModel, supportsStartEndFrames } from '../../config/api.constants';
import { jimengCliModelVersion, probeJimengCliProxy } from '../jimengCliUrl';
import { genModelSettingsPatch } from '../../components/nodes/genImageVideo/genModelSettingsPatch';
import type { CanvasNode } from '../../types';

afterEach(() => vi.unstubAllGlobals());

it.each(['dreamina', 'dreamina-canvas'])('only accepts the canvas proxy engine: %s', async engine => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok', engine }))));
    expect(await probeJimengCliProxy(0)).toBe(engine === 'dreamina-canvas');
});

it('keeps supported saved model IDs but routes every one through canvas', () => {
    for (const [id, model] of [
        ['jimeng-cli-5.0-pro', 'seedream_5.0_pro'], ['jimeng-cli-4.7', 'seedream_4.7'],
        ['jimeng-cli-seedance2.5', 'seedance_2.5'], ['jimeng-cli-seedance2.0-vip', 'seedance_2.0_vip'],
        ['jimeng-cli-seedance2.0fast-vip', 'seedance_2.0_fast_vip'], ['jimeng-cli-seedance2.0mini', 'seedance_2.0_mini'],
        ['jimeng-cli-seedance1.0-fast', 'seedance_pro_fast'],
    ]) {
        expect(jimengCliModelVersion(id)).toBe(`canvas:${model}`);
        expect(DEFAULT_API_CONFIGS.find(c => c.id === id)?.modelName).toBe(`canvas:${model}`);
    }
    expect(jimengCliModelVersion('jimeng-cli-seedance2.0-mini')).toBe('canvas:seedance_2.0_mini');
    expect(jimengCliModelVersion('jimeng-cli-video-3.0fast')).toBe('canvas:seedance_pro_fast');
    expect(getDurationsForModel('jimeng-cli-seedance2.5')).toEqual(Array.from({length:27},(_,i)=>`${i+4}s`));
    expect(getResolutionsForModel('jimeng-cli-seedance1.0-fast')).toEqual(['720P','1080P']);
    expect(supportsStartEndFrames('jimeng-cli-seedance2.5')).toBe(true);
    expect(supportsStartEndFrames('jimeng-cli-seedance1.0-fast')).toBe(false);
});

it('rejects retired models instead of silently switching or falling back to legacy execution', () => {
    for (const id of ['jimeng-cli-4.6','jimeng-cli-4.1','jimeng-cli-4.0','jimeng-cli-5.0','jimeng-cli-3.1','jimeng-cli-3.0','jimeng-cli-seedance2.0','jimeng-cli-seedance2.0fast','jimeng-cli-seedance1.5-pro']) {
        expect(DELETED_MODEL_IDS).toContain(id);
        expect(DEFAULT_API_CONFIGS.some(c => c.id === id)).toBe(false);
        expect(() => jimengCliModelVersion(id)).toThrow('重新选择');
    }
});

it('normalizes saved settings to the canvas constraints and preserves valid parameters', () => {
    expect(genModelSettingsPatch({type:'gen-image',settings:{resolution:'1K',ratio:'Auto',prompt:'keep'}} as CanvasNode,'jimeng-cli-5.0-pro')).toEqual({resolution:'1.5K'});
    expect(genModelSettingsPatch({type:'gen-image',settings:{resolution:'2K',ratio:'Auto'}} as CanvasNode,'jimeng-cli-4.5')).toEqual({ratio:'1:1'});
    expect(genModelSettingsPatch({type:'gen-video',settings:{duration:'30s',resolution:'1080P',ratio:'16:9',veoFramesMode:true}} as CanvasNode,'jimeng-cli-seedance2.5')).toBeNull();
});
