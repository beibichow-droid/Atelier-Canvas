import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../types';
import { MJ_VERSIONS } from '../../../config/api.constants';
import { applyImageModelMemoryToNodeSettings } from '../../../utils/modelSettingsMemory';
import { GenMjInstructionsPanel, MjV9Controls } from './GenMjInstructionsPanel';

// 下拉浮层的 DOM 定位仅在浏览器挂载后执行。
vi.mock('react', async importOriginal => {
    const react = await importOriginal<typeof import('react')>();
    return { ...react, useLayoutEffect: react.useEffect };
});

function renderPanel(mjVersion: string, extraSettings: Record<string, unknown> = {}, isSoonGateway = false) {
    const node = { id: 'mj', settings: { model: 'mj-v6', mjVersion, mjQuality: '2', mjMode: 'turbo', mjTile: 'x', ...extraSettings } } as CanvasNode;
    return renderToStaticMarkup(
        <GenMjInstructionsPanel node={node} isDark thumbs={[]} updateNode={() => {}} edgeToEdge isSoonGateway={isSoonGateway} />,
    );
}

it('offers and restores V9 for the MJ picker', () => {
    expect(MJ_VERSIONS[0]).toEqual({ label: 'MJ V9', value: '--v 9' });
    const settings = {};
    applyImageModelMemoryToNodeSettings('mj-v6', { mjVersion: '--v 9', mjV9Quality: '2K' }, settings);
    expect(settings).toMatchObject({ mjVersion: '--v 9', mjV9Quality: '2K' });
});

it('shows V9 controls and restores legacy controls when switching back', () => {
    const v9 = renderPanel('--v 9');
    for (const text of ['思考模式', '原生高清', '无缝平铺', '横向', 'Fast', 'Relax', '风格', '图片提示词', '重置', '收起面板']) expect(v9).toContain(text);
    for (const text of ['质量', '主体', 'Turbo', '风格参考版本']) expect(v9).not.toContain(text);
    expect(v9).toContain('max="3" step="0.1"');
    expect(v9).toContain('max-h-[min(46vh,360px)]');
    expect(v9).toContain('-mb-2');
    const v7 = renderPanel('--v 7');
    for (const text of ['质量', '主体参考权重', '风格参考版本']) expect(v7).toContain(text);
    for (const text of ['思考模式', '无缝平铺', '原生高清']) expect(v7).not.toContain(text);
    expect(renderPanel('--v 8.2')).toContain('原生高清');
});

it('renders Soon Midjourney-v9 quality tiers, blend mode, and 4K restrictions without Fast/Relax or --hd', () => {
    const soon1k = renderPanel('--v 9', { mjV9Quality: '1K' }, true);
    for (const text of ['模式', '生图', '融图', '画质', '1K', '2K', '4K', '思考模式', '原始模式', '无缝平铺', '0/1']) {
        expect(soon1k).toContain(text);
    }
    for (const text of ['原生高清', 'Fast', 'Relax', '主体']) {
        expect(soon1k).not.toContain(text);
    }

    const soon4k = renderPanel('--v 9', { mjV9Quality: '4K', mjThinking: true }, true);
    expect(soon4k).toContain('4K 模式不支持 --thinking');
    expect(soon4k).toContain('4K 不支持');

    const soonBlend = renderPanel('--v 9', { mjV9Action: 'blend' }, true);
    expect(soonBlend).toContain('融图素材');
    expect(soonBlend).toContain('0/5');
    expect(soonBlend).not.toContain('风格化程度');
});

it('keeps stacked MjV9Controls cleanly', () => {
    const stacked = renderToStaticMarkup(
        <MjV9Controls settings={{ mjTile: 'both', mjV9Mode: 'relax' }} onChange={() => {}} isDark />,
    );
    expect(stacked).toContain('思考模式');
    expect(stacked).toContain('双向');
    expect(stacked).toContain('Relax');
});
