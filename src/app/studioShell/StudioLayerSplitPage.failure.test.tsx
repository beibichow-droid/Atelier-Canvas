import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { createLayerSplitDraft } from './studioLayerSplit';
import StudioLayerSplitPage from './StudioLayerSplitPage';

const raw = '改图请求失败: 400 {"error":{"message":"请使用 SoonStudio 登录或个人中心 sk-soon_ API Key。","type":"byok_disabled"}}';

describe('layer split failure card', () => {
    it('keeps the error inside the card and offers delete', () => {
        const store = new Map<string, string>();
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
            removeItem: (key: string) => { store.delete(key); },
        } });
        const failed: HistoryItem = {
            id: 'failed-split',
            type: 'image',
            url: '',
            prompt: '图层拆分',
            studioTool: 'layer-split',
            layerSplitGroupId: 'group',
            time: '',
            status: 'failed',
            progress: 0,
            modelName: 'Nano Banana 2.1',
            errorMsg: raw,
        };
        const html = renderToStaticMarkup(createElement(StudioLayerSplitPage, {
            draft: createLayerSplitDraft(),
            setDraft: () => {},
            job: null,
            busy: false,
            history: [failed],
            onRun: () => {},
            onCancel: () => {},
            onBack: () => {},
            onDeleteFailed: () => {},
        }));
        expect(html).toContain('删除失败任务');
        expect(html).toContain('请使用 SoonStudio 登录或个人中心 sk-soon_ API Key。');
        expect(html).not.toContain('byok_disabled');
        expect(html).toContain('sg-placeholder is-error');
    });
});
