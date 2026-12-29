import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { notifyPreviewGenerateFailed, notifyPreviewEventForLease } from './generationCanvasEffects';
import { bindDocumentCanvasWrites } from './generationDocumentCanvasWrites';
import { createGenerationDocumentSession } from './generationDocumentSession';
import { writeNode } from '../__tests__/generationNodeWriteTestRuntime';

describe('预览失败 DOM 事件身份', () => {
    it('无写入身份时不派发 window 事件', () => {
        const dispatchEvent = vi.fn();
        vi.stubGlobal('window', { dispatchEvent });
        notifyPreviewGenerateFailed(vi.fn(), 'preview');
        expect(dispatchEvent).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('当前租约派发 previewNodeId，切项目后不再通知', () => {
        const dispatchEvent = vi.fn();
        vi.stubGlobal('CustomEvent', class {
            type: string;
            detail: unknown;
            constructor(type: string, init?: { detail?: unknown }) {
                this.type = type;
                this.detail = init?.detail;
            }
        });
        vi.stubGlobal('window', { dispatchEvent });
        let current = true;
        const writes = bindDocumentCanvasWrites((action) => {
            const nodes = [writeNode('preview', { type: 'preview' })];
            if (typeof action === 'function') action(nodes);
        }, () => current);

        notifyPreviewGenerateFailed(writes.updateNode, 'preview');
        expect(dispatchEvent).toHaveBeenCalledOnce();
        expect(dispatchEvent.mock.calls[0][0]).toMatchObject({
            type: 'previewGenerateFailed',
            detail: { previewNodeId: 'preview' },
        });

        current = false;
        dispatchEvent.mockClear();
        notifyPreviewGenerateFailed(writes.updateNode, 'preview');
        expect(dispatchEvent).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('空预览 ID 不派发；刷新入口走身份通知', () => {
        const dispatchEvent = vi.fn();
        vi.stubGlobal('window', { dispatchEvent });
        const writes = bindDocumentCanvasWrites(vi.fn(), () => true);
        notifyPreviewGenerateFailed(writes.updateNode, '  ');
        expect(dispatchEvent).not.toHaveBeenCalled();
        vi.unstubAllGlobals();

        const refresh = fs.readFileSync(path.resolve('src/hooks/useTaskRefresh.ts'), 'utf8');
        expect(refresh).toContain('notifyPreviewGenerateFailed');
        expect(refresh).not.toContain("new CustomEvent('previewGenerateFailed'");
    });
});

describe('节点壳预览事件的文档租约', () => {
    it('当前租约派发；切项目后用点击时租约不再通知', () => {
        const dispatchEvent = vi.fn();
        vi.stubGlobal('CustomEvent', class {
            type: string;
            detail: unknown;
            constructor(type: string, init?: { detail?: unknown }) {
                this.type = type;
                this.detail = init?.detail;
            }
        });
        vi.stubGlobal('window', { dispatchEvent });
        const documentSession = createGenerationDocumentSession();
        documentSession.replace('项目甲', false);
        const lease = documentSession.lease();
        notifyPreviewEventForLease(lease, 'preview', 'previewGenerateFailed');
        expect(dispatchEvent).toHaveBeenCalledOnce();
        expect(dispatchEvent.mock.calls[0][0]).toMatchObject({
            type: 'previewGenerateFailed',
            detail: { previewNodeId: 'preview' },
        });

        documentSession.replace('项目乙', false);
        dispatchEvent.mockClear();
        notifyPreviewEventForLease(lease, 'preview', 'previewGenerationStarted');
        expect(dispatchEvent).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('无租约仍派发；空 ID 不派发；节点壳不再裸 CustomEvent', () => {
        const dispatchEvent = vi.fn();
        vi.stubGlobal('CustomEvent', class {
            type: string;
            detail: unknown;
            constructor(type: string, init?: { detail?: unknown }) {
                this.type = type;
                this.detail = init?.detail;
            }
        });
        vi.stubGlobal('window', { dispatchEvent });
        notifyPreviewEventForLease(undefined, 'preview', 'previewGenerateFailed');
        expect(dispatchEvent).toHaveBeenCalledOnce();
        dispatchEvent.mockClear();
        notifyPreviewEventForLease({ isCurrent: () => true }, '  ', 'previewGenerateFailed');
        expect(dispatchEvent).not.toHaveBeenCalled();
        vi.unstubAllGlobals();

        const chromeFiles = [
            'src/components/nodes/nodeGroups/CoreNodesGroup.tsx',
            'src/components/nodes/GenImageVideoNodeInline.tsx',
            'src/components/nodes/MotionControlNodeInline.tsx',
        ];
        for (const relative of chromeFiles) {
            const source = fs.readFileSync(path.resolve(relative), 'utf8');
            expect(source).toContain('notifyPreviewEventForLease');
            expect(source).not.toContain("new CustomEvent('previewGenerateFailed'");
            expect(source).not.toContain("new CustomEvent('previewGenerationStarted'");
            expect(source).not.toContain('new CustomEvent("previewGenerateFailed"');
            expect(source).not.toContain('new CustomEvent("previewGenerationStarted"');
        }
        const motionGroup = fs.readFileSync(
            path.resolve('src/components/nodes/nodeGroups/IntegrationNodesGroup.tsx'),
            'utf8',
        );
        expect(motionGroup).toContain('documentSession={props.documentSession}');
    });
});
