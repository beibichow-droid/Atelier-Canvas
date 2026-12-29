import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
    getAgentRuntimeApproval,
    requestAgentRuntimeApproval,
    resolveAgentRuntimeApproval,
} from '../../stores/agentRuntimeApprovalStore';
import { CanvasAgentRuntimeApproval } from './CanvasAgentRuntimeApproval';
import {
    getProductionDiffPreview,
    requestProductionDiffPreview,
    resolveProductionDiffPreview,
    type ProductionDiffPreview,
} from '../../stores/productionDiffPreviewStore';

afterEach(() => {
    const active = getAgentRuntimeApproval();
    if (active) resolveAgentRuntimeApproval(active.id, 'deny');
    const preview = getProductionDiffPreview();
    if (preview) resolveProductionDiffPreview(preview.id, false);
});

describe('CanvasAgentRuntimeApproval', () => {
    it('shows the supervised generation confirmation even on an empty canvas without the production zone', async () => {
        const preview: ProductionDiffPreview = {
            id: 'generation-approval', runId: 'run', title: '执行前改动预览',
            summary: '新增 1 · 运行 1', createdAt: 1,
            operations: [
                { id: 'create', kind: 'create', label: '新增 水壶使用场景', nodeType: 'gen-image' },
                { id: 'run', kind: 'run', label: '提交图片生成' },
            ],
        };
        const pending = requestProductionDiffPreview(preview);
        const html = renderToStaticMarkup(createElement(CanvasAgentRuntimeApproval, { isDark: false }));
        expect(html).toContain('执行前改动预览');
        expect(html).toContain('新增 水壶使用场景');
        expect(html).toContain('提交图片生成');
        expect(html).toContain('允许这一次');
        resolveProductionDiffPreview(preview.id, true);
        await expect(pending).resolves.toBe(true);
        expect(getProductionDiffPreview()).toBeNull();
    });

    it('keeps inline approvals in the harness card instead of the overlay', () => {
        requestAgentRuntimeApproval({
            id: 'inline-approval',
            title: '执行命令需要批准',
            summary: 'node --version',
            tool: 'run_command',
            risk: 'high',
        });
        const html = renderToStaticMarkup(createElement(CanvasAgentRuntimeApproval, { isDark: true, placement: 'inline' }));
        expect(html).toContain('studio-harness-approval');
        expect(html).toContain('data-placement="inline"');
        expect(html).not.toContain('is-overlay');
        expect(html).toContain('允许这一次');
    });

    it('shows the queued canvas confirmation after the higher priority runtime approval ends', async () => {
        const pending = requestProductionDiffPreview({ id: 'queued-diff', runId: 'run',
            title: '执行前改动预览', summary: '新增 1', operations: [], createdAt: 1 });
        requestAgentRuntimeApproval({ id: 'runtime-first', title: '高风险操作', summary: '运行命令',
            tool: 'run_command', risk: 'high' });
        const render = () => renderToStaticMarkup(createElement(CanvasAgentRuntimeApproval, { isDark: true }));
        expect(render()).toContain('高风险操作');
        expect(render()).not.toContain('执行前改动预览');
        resolveAgentRuntimeApproval('runtime-first', 'deny');
        expect(render()).toContain('执行前改动预览');
        resolveProductionDiffPreview('queued-diff', false);
        await expect(pending).resolves.toBe(false);
        expect(render()).toBe('');
    });
});
