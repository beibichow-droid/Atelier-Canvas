import { expect, it } from 'vitest';
import { isGptImage2ApiModel, resolveGptImageFamilyApiQuality } from '../gptImage2OfficialSize';

it.each([
    ['gpt-image-2', 'low', 'medium', 'low'],
    ['gpt-image-2', undefined, 'medium', 'medium'],
    ['gpt-image-2', 'auto', undefined, 'high'],
    ['gpt-image-2.5-sunburst', 'max', 'high', 'max'],
    ['gpt-image-2.5-flare', 'xhigh', undefined, 'xhigh'],
    ['gpt-image-2.5-flare', undefined, undefined, 'auto'],
    ['gpt-image-2.5-sunburst', undefined, 'xhigh', 'xhigh'],
])('%s 的扩图质量兼容当前选择、记忆与模型默认值', (model, selected, saved, expected) => {
    expect(isGptImage2ApiModel(model)).toBe(true);
    expect(resolveGptImageFamilyApiQuality(model, selected, saved)).toBe(expected);
});
