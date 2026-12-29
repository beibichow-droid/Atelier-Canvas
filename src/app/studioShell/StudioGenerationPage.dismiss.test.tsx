import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { STUDIO_GENERATION_WORKSPACE_ID } from './studioGenerationStorage';
import StudioGenerationPage from './StudioGenerationPage';

const model: ApiConfig = { id: 'nano', provider: 'Nano Banana 2 Lite', modelName: 'nano', type: 'Image', key: '', url: '' };
const picture = 'https://media.example/kept.png';
const session = { sessionId: 'session', roundId: 'kept-round', createdAt: 1, prompt: '保留下来的成图', references: [] };
const failedSession = { sessionId: 'session', roundId: 'failed-round', createdAt: 2, prompt: '失败的这一条', references: [] };

function node(id: string, meta: typeof session, extra: Partial<CanvasNode> = {}): CanvasNode {
    return { id, type: 'gen-image', x: 0, y: 0, width: 300, height: 200, settings: { model: model.id, studioGeneration: meta }, ...extra };
}

describe('failed generation card dismissal', () => {
    it('shows delete only on the failed card and leaves the finished picture in place', () => {
        const store = new Map<string, string>([[`qiaodoumayi_generation_session:${STUDIO_GENERATION_WORKSPACE_ID}`, 'session']]);
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
            removeItem: (key: string) => { store.delete(key); },
        } });
        const document = createGenerationDocumentSession();
        document.commit(STUDIO_GENERATION_WORKSPACE_ID, false);
        document.activate();
        const history: HistoryItem[] = [{ id: 'kept-history', sourceNodeId: 'kept', type: 'image', url: picture, originalUrl: picture, prompt: '历史里的图', time: '12:00', status: 'completed', progress: 100, modelName: 'Nano' }];
        const html = renderToStaticMarkup(createElement(StudioGenerationPage, {
            nodes: [
                node('kept', session, { content: picture }),
                node('failed', failedSession, { errorMsg: 'sk-soon_ API Key 未配置' }),
            ],
            connections: [{ id: 'edge', from: 'ref', to: 'failed' }],
            history, models: [model], loading: false, document,
            setNodes: () => {}, setConnections: () => {}, generate: () => {},
        }));
        expect(html).toContain('删除失败任务');
        expect(html).toContain('失败的这一条');
        expect(html).toContain('保留下来的成图');
        expect(html).toContain(picture);
        expect(html.split('删除失败任务').length).toBe(2);
    });

    it('keeps round header minimal without kind prefix or channel name and moves actions into header', () => {
        const store = new Map<string, string>([[`qiaodoumayi_generation_session:${STUDIO_GENERATION_WORKSPACE_ID}`, 'session']]);
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
            removeItem: (key: string) => { store.delete(key); },
        } });
        const document = createGenerationDocumentSession();
        document.commit(STUDIO_GENERATION_WORKSPACE_ID, false);
        document.activate();
        const html = renderToStaticMarkup(createElement(StudioGenerationPage, {
            nodes: [node('kept', session, { content: picture, settings: { model: model.id, ratio: '16:9', resolution: '1K', platformGroup: 'Gemini优质', studioGeneration: session } })],
            connections: [], history: [], models: [model], loading: false, document,
            setNodes: () => {}, setConnections: () => {}, generate: () => {},
        }));
        const header = html.match(/<div class="sg-sent-header">[\s\S]*?<\/div><div class="sg-results"/)?.[0] || '';
        expect(header).toContain('Nano Banana 2 Lite');
        expect(header).toContain('16:9');
        expect(header).toContain('1K');
        expect(header).toContain('重新编辑');
        expect(header).toContain('再次生成');
        expect(header).toContain('<time>');
        expect(header).not.toContain('图片模型');
        expect(header).not.toContain('Gemini优质');
        const actions = html.match(/<div class="sg-result-actions">[\s\S]*?<\/div>/)?.[0] || '';
        expect(actions).not.toContain('<time>');
    });
});
