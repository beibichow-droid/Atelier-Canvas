import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CanvasModelMappingFields } from './CanvasModelMappingFields';
import { DEFAULT_API_CONFIGS } from '../../../config/api.constants';
import { copyModelTemplate } from '../../../config/customModelTemplates';
import { createCustomMediaProtocol } from '../../../config/customMediaProtocol';

vi.mock('./CanvasModelMappingSelect', () => ({
    CanvasModelMappingSelect: ({ templates }: { templates: { id: string; provider: string }[] }) =>
        <div>通用参数（手动设置选项）{templates.map(option => <span key={option.id} data-option={option.id}>{option.provider}</span>)}</div>,
}));

it('添加和编辑 GPT 兼容模型时显示分辨率勾选，保留已保存的子集', () => {
    const config = copyModelTemplate(DEFAULT_API_CONFIGS.find(config => config.id === 'gpt-image-2.6-sunburst')!, 'custom-options');
    const render = (resolutions?: string[]) => renderToStaticMarkup(<CanvasModelMappingFields config={{ ...config, resolutions }}
        dropdown={{ isDark: true, activeDropdown: null, setActiveDropdown: () => {} }} update={() => {}} />);
    const initial = render();
    expect(initial).toContain('可选分辨率');
    for (const label of ['自适应', '1K', '2K', '4K', '自定义尺寸', '恢复模板默认']) expect(initial).toContain(label);
    expect(initial.match(/checked=""/g)).toHaveLength(5);
    const edited = render(['2K']);
    expect(edited.match(/checked=""/g)).toHaveLength(1);
    expect(edited).toContain('disabled=""');
});

it('通用 HTTP 模型可直接填写服务商分辨率，旧 GPT 1.5 不出现 4K 勾选', () => {
    const config = copyModelTemplate(DEFAULT_API_CONFIGS.find(config => config.id === 'gpt-image-1.5')!, 'custom-options');
    const dropdown = { isDark: true, activeDropdown: null, setActiveDropdown: () => {} };
    const generic = renderToStaticMarkup(<CanvasModelMappingFields config={{ ...config, templateId: undefined,
        customProtocol: createCustomMediaProtocol(), resolutions: ['1536', '2048'] }} dropdown={dropdown} update={() => {}} />);
    expect(generic).toContain('服务商分辨率选项（逗号分隔）');
    expect(generic).toContain('value="1536, 2048"');
    const legacy = renderToStaticMarkup(<CanvasModelMappingFields config={config} dropdown={dropdown} update={() => {}} />);
    expect(legacy).not.toContain('type="checkbox"');
    expect(legacy).toContain('当前接口模板不提供独立分辨率选项');
});

it.each(['Image', 'Video'] as const)('%s 映射列表列出内置模板并按名称推荐', type => {
    const sample = DEFAULT_API_CONFIGS.find(config => config.type === type && !config.isCustom)!;
    const markup = renderToStaticMarkup(<CanvasModelMappingFields config={{ ...sample, id: 'custom-mapping', isCustom: true, modelName: sample.id }}
        dropdown={{ isDark: true, activeDropdown: null, setActiveDropdown: () => {} }} update={() => {}} />);
    expect(markup).toContain(`data-option="${sample.id}"`);
    expect(markup).toContain('通用参数（手动设置选项）');
});
