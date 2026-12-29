import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HistoryItem } from '../../types';
import { harnessConversationImages, harnessImageEntries, HarnessImagePlaceholder, StudioHarnessImages } from './StudioHarnessImagePanel';
import { StudioHarnessImageGallery } from './StudioHarnessImageGallery';
import { getHarnessImages, harnessWorkspaceImageHints, observeHarnessImageHistory, updateHarnessWorkspaceSave, type HarnessImageReference } from './studioHarnessImages';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { pickLocalSkillOssDisplayUrl } from '../../utils/localSkillImageDisplay';

const completed: HistoryItem = { id: 'job', type: 'image', status: 'completed', url: '', time: '12:00', timestamp: 1 };

it('does not use another workspace’s result for an identically named file or a stale receipt', () => {
    const root = 'D:/Desk/Project';
    const otherRoot = 'D:/Harness/Project';
    const scope = conversationScopeKey('studio-home', root, 'shared-thread-id');
    const otherScope = conversationScopeKey('studio-home', otherRoot, 'shared-thread-id');
    const path = 'outputs/scene.png';
    const image = (id: string, workspaceRoot: string, ownerScope: string, messageId: string): HistoryItem => ({
        ...completed, id, url: `https://bucket.oss-cn-hangzhou.aliyuncs.com/images/${id}.png`,
        harnessImage: { scope: ownerScope, workspaceRoot, workspaceFiles: [path], requestId: 'request', messageId, modelId: 'model', ratio: '16:9', resolution: '1K', phase: 'running' },
    });
    const own = image('own-scene', root, scope, 'reply');
    const foreign = image('foreign-scene', otherRoot, otherScope, 'reply');
    const inconsistent = image('wrong-owner', root, otherScope, 'reply');
    const stale = image('old-scene', root, scope, 'old-reply');
    const records = [foreign, inconsistent, own].map(item => ({ item, saved: true }));
    const hints = harnessWorkspaceImageHints(records, root);
    expect(hints.map(hint => hint.url)).toEqual([own.url]);
    expect(pickLocalSkillOssDisplayUrl('D:\\Desk\\Project\\outputs\\scene.png', hints, root)).toBe(own.url);
    expect(pickLocalSkillOssDisplayUrl('other/scene.png', hints, root)).toBeUndefined();

    observeHarnessImageHistory([own, foreign, stale], true);
    const html = renderToStaticMarkup(createElement(StudioHarnessImages, {
        scope, ownerMessageId: 'reply', compact: true, hideDetail: true,
        references: [{ requestId: 'request', historyIds: [own.id, foreign.id, stale.id] }],
    }));
    expect(html).toContain(own.url);
    expect(html).not.toContain(foreign.url);
    expect(html).not.toContain(stale.url);
});
it('updates workspace-save status on persisted images immediately while retaining SQL media and scope ownership', () => {
    const item: HistoryItem = { ...completed, id: 'workspace-save-status', url: 'https://example.test/original.png', harnessImage: { scope: 'save-owner', requestId: 'save-request', messageId: 'reply', modelId: 'model', ratio: '1:1', resolution: '1K', phase: 'running' } };
    observeHarnessImageHistory([item], true, true);
    updateHarnessWorkspaceSave(item.id, 'other-session', { workspaceSaveState: 'saved' });
    expect(getHarnessImages().find(record => record.item.id === item.id)?.item.harnessImage?.workspaceSaveState).toBeUndefined();
    updateHarnessWorkspaceSave(item.id, 'save-owner', { workspaceSaveState: 'error', workspaceSaveError: 'disk full' });
    // A cold history index must not hide a newly reported disk failure.
    observeHarnessImageHistory([{ ...item, url: '' }]);
    const record = getHarnessImages().find(record => record.item.id === item.id)!;
    expect(record).toMatchObject({ saved: true, item: { url: item.url, harnessImage: { workspaceSaveState: 'error', workspaceSaveError: 'disk full' } } });
    const html = renderToStaticMarkup(createElement(StudioHarnessImages, { scope: 'save-owner', references: [{ requestId: 'save-request', historyIds: [item.id] }], compact: true }));
    expect(html).toContain('重试保存到工作区');
    expect(html).toContain('disk full');
});
it('hides the finished status and workspace links once the image is saved', () => {
    const item: HistoryItem = { ...completed, id: 'saved-bar', url: 'https://example.test/done.png', prompt: '开心撞撞', modelName: 'GPT Image', harnessImage: { scope: 'saved-bar', requestId: 'saved-request', messageId: 'reply', modelId: 'model', ratio: '1:1', resolution: '2K', phase: 'running', workspaceSaveState: 'saved', workspaceFiles: ['outputs/images/done.png'] } };
    observeHarnessImageHistory([item], true, true);
    const html = renderToStaticMarkup(createElement(StudioHarnessImages, { scope: 'saved-bar', references: [{ requestId: 'saved-request', historyIds: [item.id] }] }));
    expect(html).toContain('https://example.test/done.png');
    expect(html).not.toContain('已完成');
    expect(html).not.toContain('已保存到工作区');
    expect(html).not.toContain('预览成果');
    expect(html).not.toContain('打开文件夹');
});
describe('Harness conversation image gallery', () => {
    it('includes only completed generated slots belonging to this conversation', () => {
        const item: HistoryItem = { ...completed, timestamp: 20, mjImages: ['https://example.test/a.png', 'https://example.test/b.png'],
            harnessImage: { scope: 'gallery', requestId: 'request', messageId: 'reply', modelId: 'model', ratio: '16:9', resolution: '2K', phase: 'running' } };
        const records = [item, { ...item, id: 'foreign', harnessImage: { ...item.harnessImage!, scope: 'other' } },
            { ...item, id: 'pending', status: 'generating' as const }, { ...item, id: 'failed', status: 'failed' as const },
            { ...item, id: 'video', type: 'video' as const }, { ...item, id: 'unreferenced' }].map(item => ({ item, saved: true }));
        const refs = [{ requestId: 'request', historyIds: ['job', 'foreign', 'pending', 'failed', 'video'] }];
        const images = harnessConversationImages('gallery', refs, records);
        expect(images.map(image => image.entry.id)).toEqual(['job:0', 'job:1']);
        expect(images.map(image => image.aspectRatio)).toEqual([16 / 9, 16 / 9]);
        expect(harnessConversationImages('gallery', [], records)).toEqual([]);
        expect(harnessConversationImages('gallery', refs, [{ item: { ...item, width: 800, height: 600 }, saved: true }])[0].aspectRatio).toBe(4 / 3);
    });

    it('shows image tiles without prompts, generation metadata or failed placeholders', () => {
        const images = harnessConversationImages('gallery', [{ requestId: 'request', historyIds: ['job'] }], [{ saved: true, item: {
            ...completed, prompt: 'private prompt', url: 'https://example.test/result.png',
            harnessImage: { scope: 'gallery', requestId: 'request', messageId: 'reply', modelId: 'model', ratio: '1:1', resolution: '2K', phase: 'running' },
        } }]);
        const html = renderToStaticMarkup(createElement(StudioHarnessImageGallery, { images, loaded: true }));
        expect(html).toContain('aria-label="查看生成图片 1"');
        expect(html).toContain('https://example.test/result.png');
        expect(html).not.toMatch(/private prompt|harness-image-prompt|harness-image-meta|harness-image-placeholder/);
        const empty = renderToStaticMarkup(createElement(StudioHarnessImageGallery, { images: [], loaded: true }));
        expect(empty).toContain('本会话还没有生成图片');
    });
});
describe('Harness image result media', () => {
    it('animates active generation while keeping failed and unknown results still', () => {
        const placeholder = (status: HistoryItem['status'], error?: string) => renderToStaticMarkup(createElement(HarnessImagePlaceholder, { record: { item: { ...completed, status }, saved: true, error } }));
        expect(placeholder('generating')).toContain('is-creating');
        expect(placeholder('generating')).toContain('aria-busy="true"');
        expect(placeholder('failed')).not.toContain('is-creating');
        expect(placeholder('failed')).toContain('生成失败');
        expect(placeholder('generating', 'missing task id')).toContain('状态待确认');
        expect(placeholder('generating', 'missing task id')).not.toContain('is-creating');
    });
    it('keeps all local image slots when the closed history index has removed ephemeral URLs', () => {
        const entries = harnessImageEntries({ ...completed, _assetId: 'image-a', _mjAssetIds: ['image-a', 'image-b'] });
        expect(entries.map(entry => entry.assetId)).toEqual(['image-a', 'image-b']);
    });
    it('opens each OSS original instead of resolving every thumbnail to the first image', () => {
        const urls = ['https://example.test/a.png', 'https://example.test/b.png'];
        const entries = harnessImageEntries({ ...completed, mjImages: urls, _ossRemoteUrl: urls[0], _globalOssUrlOnly: true });
        expect(entries.map(entry => entry.ossRemoteUrl)).toEqual(urls);
        expect(harnessImageEntries({ ...completed, _ossRemoteUrl: urls[0] })[0].originalUrl).toBe(urls[0]);
    });
    it('pairs the saved OSS thumbnail with its hosted original when the session blob expired', () => {
        const original = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/images/cafe.png';
        const thumb = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/thumbnails/cafe.webp';
        const [entry] = harnessImageEntries({ ...completed, _globalOssUrlOnly: true, url: thumb, originalUrl: 'blob:expired',
            _ossThumbnailUrl: thumb, _ossRemoteUrl: original });
        expect(entry).toMatchObject({ originalUrl: original, thumbnailUrl: thumb, ossRemoteUrl: original });
    });
    it('does not render an input or in-progress URL as a completed result', () => {
        expect(harnessImageEntries({ ...completed, status: 'generating', url: 'https://example.test/ref.png' })).toEqual([]);
    });
    it('uses the shared video preview when a result is a video', () => {
        const [entry] = harnessImageEntries({ ...completed, type: 'video', originalUrl: 'https://example.test/clip.mp4', videoPosterUrl: 'https://example.test/poster.jpg' });
        expect(entry).toMatchObject({ mediaType: 'video', originalUrl: 'https://example.test/clip.mp4', thumbnailUrl: 'https://example.test/poster.jpg' });
    });
});

describe('Harness current generation records', () => {
    const requests = (scope: string, references: HarnessImageReference[], requestId?: string) =>
        [...renderToStaticMarkup(createElement(StudioHarnessImages, { scope, references, requestId })).matchAll(/data-image-request="([^"]+)"/g)].map(match => match[1]);

    it('shows every request in the selected reply, including before SQL has loaded', () => {
        const refs = [
            { requestId: 'old', historyIds: ['old-image'], messageId: 'previous-reply' },
            { requestId: 'first', historyIds: ['first-image'], messageId: 'current-reply' },
            { requestId: 'second', historyIds: ['second-image'], messageId: 'current-reply' },
        ];
        expect(requests('current-turn', refs)).toEqual(['second', 'first']);
        expect(requests('current-turn', refs, 'first')).toEqual(['second', 'first']);
        expect(requests('current-turn', refs, 'old')).toEqual(['old']);
        const compact = renderToStaticMarkup(createElement(StudioHarnessImages, { scope: 'current-turn', references: refs.slice(1), compact: true }));
        expect([...compact.matchAll(/data-image-request="([^"]+)"/g)].map(match => match[1])).toEqual(['first', 'second']);
    });

    it('recovers the reply grouping from existing SQL metadata', () => {
        const refs = ['old', 'first', 'second'].map(requestId => ({ requestId, historyIds: [`sql-${requestId}`] }));
        observeHarnessImageHistory(refs.map(ref => ({
            ...completed, id: ref.historyIds[0], status: 'generating',
            harnessImage: { scope: 'restored-turn', messageId: ref.requestId === 'old' ? 'previous' : 'current', requestId: ref.requestId, modelId: 'model', ratio: '1:1', resolution: '2K', phase: 'running' },
        })), true, true);
        expect(requests('restored-turn', refs, 'second')).toEqual(['second', 'first']);
    });

    it('keeps unrelated requests separate when reply ownership is unavailable', () => {
        const refs = ['first', 'second'].map(requestId => ({ requestId, historyIds: [`unknown-${requestId}`] }));
        expect(requests('unknown-turn', refs, 'first')).toEqual(['first']);
    });
});
