import { expect, it } from 'vitest';
import { validateRecreateOptions } from './jimengRecreate';
import { JIMENG_CANVAS_RECREATE_MODELS } from '../../utils/jimengCanvasModels';

it('validates recreate Pro and Lite model options strictly', () => {
    expect(JIMENG_CANVAS_RECREATE_MODELS).toHaveLength(2);
    expect(() => validateRecreateOptions({
        model: 'dreamina_seedance_45_pro_recast', subMode: 'creative_recast', resolution: '1080p', refCount: 30,
    })).not.toThrow();
    expect(() => validateRecreateOptions({
        model: 'dreamina_wan_30_recast', subMode: 'creative_recast', resolution: '1080p', refCount: 2,
    })).toThrow('不支持此复刻方式');
    expect(() => validateRecreateOptions({
        model: 'dreamina_wan_30_recast', subMode: 'object_swap', resolution: '480p', refCount: 2,
    })).toThrow('720p / 1080p');
    expect(() => validateRecreateOptions({
        model: 'dreamina_wan_30_recast', subMode: 'object_swap', resolution: '', refCount: 11,
    })).toThrow('1–10');
    expect(() => validateRecreateOptions({
        model: 'dreamina_seedance_45_pro_recast', subMode: 'motion_transfer', resolution: '', refCount: 0,
    })).toThrow('1–30');
});
