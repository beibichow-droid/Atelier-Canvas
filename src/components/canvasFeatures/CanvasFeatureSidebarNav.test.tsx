import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CanvasFeatureSidebarNav } from './CanvasFeatureSidebarNav';
import { resolveCanvasFeatureAvailability } from './canvasFeatureNav';

const allAvailable = resolveCanvasFeatureAvailability({
    hasConnectionDisplay: true,
    hasGrid: true,
    hasInteraction: true,
    hasDeleteButton: true,
    hasModelChannels: true,
    hasSound: true,
});

describe('CanvasFeatureSidebarNav', () => {
    it('collapses extension tools by default and omits noisy count badges', () => {
        const html = renderToStaticMarkup(
            <CanvasFeatureSidebarNav
                activeId="connection"
                onSelect={() => {}}
                availability={allAvailable}
                counts={{ connection: 8, canvas: 12, interaction: 9, node: 9, channels: 4, sound: 5 }}
            />,
        );
        expect(html).toContain('连线');
        expect(html).toContain('画布');
        expect(html).toContain('交互');
        expect(html).toContain('节点');
        expect(html).toContain('模型渠道');
        expect(html).toContain('提示音');
        expect(html).toContain('扩展与工具');
        expect(html).toContain('aria-expanded="false"');
        expect(html).not.toContain('settings-workspace-nav-count');
        expect(html).not.toContain('清理缓存');
        expect(html).not.toContain('平台令牌');
    });

    it('expands extension tools automatically when a tool page is active', () => {
        const html = renderToStaticMarkup(
            <CanvasFeatureSidebarNav
                activeId="media"
                onSelect={() => {}}
                availability={allAvailable}
            />,
        );
        expect(html).toContain('aria-expanded="true"');
        expect(html).toContain('图床');
        expect(html).toContain('清理缓存');
        expect(html).toContain('is-active');
    });
});
