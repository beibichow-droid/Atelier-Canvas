import { describe, expect, it } from 'vitest';
import { resolveGenQualityControls as resolve, usesGenQualityMemory } from './resolveGenQualityControls';

describe('生成质量派生边界', () => {
    it('Grok 保留中低两档、专属字段和有效记忆回退', () => {
        const value = resolve('gen-image', 'grok-imagine-image-2.0', { grokImageQuality: 'high' }, { grokImageQuality: 'low' });
        expect(value).toEqual({ field: 'grokImageQuality', selected: 'low', options: [{ value: 'medium', label: '中' }, { value: 'low', label: '低' }] });
        expect(resolve('gen-image', 'grok-imagine-image-2.0-fal', { grokImageQuality: 'high' }, { grokImageQuality: 'low' })).toEqual({
            field: 'grokImageQuality',
            selected: 'low',
            options: [{ value: 'medium', label: '中' }, { value: 'low', label: '低' }],
        });
        expect(usesGenQualityMemory('gen-image', 'grok-imagine-image-2.0-fal')).toBe(true);
        expect(resolve('gen-image', 'grok-imagine-image-fal').options).toBeUndefined();
        expect(resolve('gen-image', 'grok-imagine-image-quality-fal').options).toBeUndefined();
        expect(usesGenQualityMemory('gen-image', 'grok-imagine-image-fal')).toBe(false);
        expect(usesGenQualityMemory('gen-image', 'grok-imagine-image-quality-fal')).toBe(false);
    });
    it('GPT 2.5 默认 auto，并提供 max/xhigh 档', () => {
        expect(resolve('gen-image', 'gpt-image-2.5-sunburst').selected).toBe('auto');
        expect(resolve('gen-image', 'gpt-image-2.5-flare').options?.map(x => x.value)).toEqual([
            'auto', 'max', 'xhigh', 'high', 'medium', 'low',
        ]);
        expect(resolve('gen-image', 'gpt-image-2.5-sunburst', { gptImageQuality: 'max' }).selected).toBe('max');
        expect(resolve('gen-image', 'gpt-image-2.5-flare', { gptImageQuality: 'invalid' }, { gptImageQuality: 'xhigh' }).selected).toBe('auto');
        expect(resolve('gen-image', 'gpt-image-2.5-sunburst', {}, { gptImageQuality: 'xhigh' }).selected).toBe('xhigh');
        expect(usesGenQualityMemory('gen-image', 'gpt-image-2.5-flare')).toBe(true);
        expect(resolve('gen-image', 'gpt-image-2.5-sunburst-fal').selected).toBe('auto');
        expect(resolve('gen-image', 'gpt-image-2.5-flare-fal').options?.map(x => x.value)).toEqual([
            'auto', 'max', 'xhigh', 'high', 'medium', 'low',
        ]);
        expect(usesGenQualityMemory('gen-image', 'gpt-image-2.5-flare-fal')).toBe(true);
    });
    it('官方非法非空值不改为有效记忆值，而回到原默认值', () => {
        expect(resolve('gen-image', 'gpt-image-2', { gptImageQuality: 'invalid' }, { gptImageQuality: 'low' }).selected).toBe('high');
    });
    it('缺省节点质量使用记忆，节点有效值优先', () => {
        expect(resolve('gen-image', 'gpt-image-2', {}, { gptImageQuality: 'low' }).selected).toBe('low');
        expect(resolve('gen-image', 'gpt-image-2', { gptImageQuality: ' MEDIUM ' }, { gptImageQuality: 'low' }).selected).toBe('medium');
    });
    it('fal 保留自动档与高默认值，不读取记忆', () => {
        const value = resolve('gen-image', 'gpt-image-2-fal', {}, { gptImageQuality: 'low' });
        expect(value.selected).toBe('high');
        expect(value.options?.map(x => x.label)).toEqual(['自动', '高', '中', '低']);
        expect(usesGenQualityMemory('gen-image', 'gpt-image-2-fal')).toBe(false);
    });
    it('旧 GPT 使用 Std 和 HD，不归一化已有字符串', () => {
        expect(resolve('gen-image', 'gpt-4o-image').options).toEqual([{ value: 'standard', label: 'Std' }, { value: 'hd', label: 'HD' }]);
        expect(resolve('gen-image', 'gpt-4o-image', { gptImageQuality: 'custom' }).selected).toBe('custom');
        expect(resolve('gen-image', 'gpt-4o-image', {}, { gptImageQuality: 'hd' }).selected).toBe('standard');
    });
    it('视频和不支持的模型不显示质量或读取记忆', () => {
        expect(resolve('gen-video', 'gpt-image-2').options).toBeUndefined();
        expect(resolve('gen-image', 'unknown').selected).toBeUndefined();
        expect(usesGenQualityMemory('gen-video', 'gpt-image-2')).toBe(false);
        expect(usesGenQualityMemory('gen-image', 'unknown')).toBe(false);
    });
    it('派生不修改参数和记忆快照', () => {
        const settings = Object.freeze({ gptImageQuality: 'low' });
        const memory = Object.freeze({ gptImageQuality: 'high' });
        expect(resolve('gen-image', 'gpt-image-2', settings, memory).selected).toBe('low');
        expect(settings.gptImageQuality).toBe('low');
        expect(memory.gptImageQuality).toBe('high');
    });
});