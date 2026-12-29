import { afterEach, describe, expect, it } from 'vitest';
import {
    acquireChatMediaIo,
    recoverChatLocalThumbAfterError,
    buildChatMediaLightboxItem,
    ChatMediaIoCancelledError,
    getChatMediaIoEpoch,
    isChatMediaIoActive,
    pickTrustedChatDisplayUrl,
    pickTrustedChatPublicUrl,
    toChatFileStoredWithResolvedUrl,
    withChatMediaIoGate,
    collectChatImageAssetsForAgent,
    scrubChatApiMessageInlineImages,
    snapshotChatApiMessagesForSend,
} from '../chatLocalMedia';
import type { ChatFile, ChatMessage } from '../../types';

describe('chat media IO gate', () => {
    const releases: Array<() => void> = [];

    afterEach(() => {
        while (releases.length) {
            releases.pop()?.();
        }
    });

    it('skips a local preview that was already cache-busted', async () => {
        await expect(recoverChatLocalThumbAfterError('asset', 'http://asset.localhost/thumb?local_preview_retry=abc')).resolves.toBeUndefined();
        await expect(recoverChatLocalThumbAfterError('', 'http://asset.localhost/thumb')).resolves.toBeUndefined();
    });

    it('is inactive until acquire, and bumps epoch on last release', () => {
        expect(isChatMediaIoActive()).toBe(false);
        const epoch0 = getChatMediaIoEpoch();
        const release = acquireChatMediaIo();
        releases.push(release);
        expect(isChatMediaIoActive()).toBe(true);
        release();
        expect(isChatMediaIoActive()).toBe(false);
        expect(getChatMediaIoEpoch()).toBe(epoch0 + 1);
    });

    it('drops queued work after panel closes', async () => {
        const release = acquireChatMediaIo();
        releases.push(release);

        let releaseBlockers!: () => void;
        const blockerGate = new Promise<void>((r) => {
            releaseBlockers = r;
        });
        const blockers = [
            withChatMediaIoGate(() => blockerGate.then(() => 'a')),
            withChatMediaIoGate(() => blockerGate.then(() => 'b')),
        ];
        await new Promise((r) => setTimeout(r, 10));

        const queued = withChatMediaIoGate(async () => 'queued');
        release();
        await expect(queued).rejects.toBeInstanceOf(ChatMediaIoCancelledError);

        releaseBlockers();
        await expect(Promise.all(blockers)).resolves.toEqual(['a', 'b']);
    });

    it('limits concurrent gated work to 2', async () => {
        const release = acquireChatMediaIo();
        releases.push(release);
        let running = 0;
        let peak = 0;
        const tasks = Array.from({ length: 5 }, () =>
            withChatMediaIoGate(async () => {
                running += 1;
                peak = Math.max(peak, running);
                await new Promise((r) => setTimeout(r, 20));
                running -= 1;
                return true;
            }),
        );
        await Promise.all(tasks);
        expect(peak).toBeLessThanOrEqual(2);
        expect(peak).toBeGreaterThanOrEqual(1);
    });
});

describe('chat OSS attachment persistence', () => {
    const ossUrl = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/images/chat-ref.png';

    it('trusts OSS preview/_ossRemoteUrl even without /images/ path requirement on url-only gateway uploads', () => {
        expect(
            pickTrustedChatPublicUrl({
                url: 'https://api.example.com/v1/files/abc',
                preview: ossUrl,
                _assetId: 'local_chat_1',
                _ossRemoteUrl: ossUrl,
            }),
        ).toBe(ossUrl);
    });

    it('does not persist official DeepSeek data URLs when OSS public url already exists', () => {
        const stored = toChatFileStoredWithResolvedUrl(
            {
                name: 'ref.png',
                type: 'image/png',
                isImage: true,
                preview: ossUrl,
                url: ossUrl,
                _ossRemoteUrl: ossUrl,
            },
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
        );
        expect(stored.url).toBe(ossUrl);
        expect(stored._ossRemoteUrl).toBe(ossUrl);
        expect(stored.content).toBeUndefined();
    });

    it('keeps OSS url after send instead of replacing with gateway/blob', () => {
        const stored = toChatFileStoredWithResolvedUrl(
            {
                name: 'ref.png',
                type: 'image/png',
                isImage: true,
                preview: ossUrl,
                url: ossUrl,
                _ossRemoteUrl: ossUrl,
                _assetId: 'local_chat_1',
            },
            'https://api.example.com/v1/files/tmp',
            'local_chat_1',
        );
        expect(stored.url).toBe(ossUrl);
        expect(stored.preview).toBe(ossUrl);
        expect(stored._ossRemoteUrl).toBe(ossUrl);
    });

    it('builds lightbox payload on OSS HTTPS, not blob or local-asset', () => {
        const item = buildChatMediaLightboxItem(
            {
                name: 'ref.png',
                type: 'image/png',
                isImage: true,
                preview: ossUrl,
                url: ossUrl,
                _ossRemoteUrl: ossUrl,
                _assetId: 'local_chat_1',
            },
            'blob:http://localhost:5173/0000ea42-4070-4a0c-bbeb-b6675eca1c23',
        );
        expect(item.url).toBe(ossUrl);
        expect(item.thumbnailUrl).toBe('blob:http://localhost:5173/0000ea42-4070-4a0c-bbeb-b6675eca1c23');
        expect(item._globalOssUrlOnly).toBe(true);
        expect(item.ossUploaded).toBe(true);
        expect(item._assetId).toBeUndefined();
    });

    it('keeps thumbnails preview and images original separate for Agent canvas', () => {
        const thumb =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/chat-ref-list.webp';
        const original =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/chat-ref.png';
        expect(
            pickTrustedChatPublicUrl({
                url: original,
                preview: thumb,
                _assetId: 'local_chat_2',
                _ossRemoteUrl: original,
            }),
        ).toBe(original);
        expect(
            pickTrustedChatDisplayUrl({
                url: original,
                preview: thumb,
                _assetId: 'local_chat_2',
                _ossRemoteUrl: original,
            }),
        ).toBe(thumb);

        const stored = toChatFileStoredWithResolvedUrl(
            {
                name: 'ref.png',
                type: 'image/png',
                isImage: true,
                preview: thumb,
                url: original,
                _ossRemoteUrl: original,
                _assetId: 'local_chat_2',
            },
            'https://api.example.com/v1/files/tmp',
            'local_chat_2',
        );
        expect(stored.url).toBe(original);
        expect(stored.preview).toBe(thumb);
        expect(stored._ossRemoteUrl).toBe(original);
    });
});

describe('collectChatImageAssetsForAgent', () => {
    const userImage = (name: string, extra: Partial<ChatFile> = {}): ChatFile => ({
        name,
        type: 'image/png',
        isImage: true,
        url: extra.url ?? `https://cdn.example/${name}`,
        ...extra,
    });

    it('keeps current-turn images even when they only have a URL', () => {
        const assets = collectChatImageAssetsForAgent(
            [],
            [userImage('upload.png', { url: 'https://cdn.example/upload.png' })],
        );
        expect(assets).toEqual([
            expect.objectContaining({
                assetId: 'https://cdn.example/upload.png',
                url: 'https://cdn.example/upload.png',
                name: 'upload.png',
            }),
        ]);
    });

    it('does not treat assistant Generated files as the current reference', () => {
        const assets = collectChatImageAssetsForAgent(
            [
                {
                    id: 'a1',
                    role: 'assistant',
                    content: '',
                    timestamp: 1,
                    files: [userImage('Generated-34.png', { _assetId: 'gen-34' })],
                } as ChatMessage,
                {
                    id: 'u1',
                    role: 'user',
                    content: '再出一张',
                    timestamp: 2,
                    files: [],
                } as ChatMessage,
            ],
            [],
        );
        expect(assets).toEqual([]);
    });

    it('keeps the history original URL when the composer only shows an OSS thumbnail', () => {
        const thumb = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/thumbnails/cover-list.webp';
        const original = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/images/cover.png';
        const assets = collectChatImageAssetsForAgent(
            [],
            [
                userImage('Generated-abc.png', {
                    preview: thumb,
                    url: thumb,
                    _ossRemoteUrl: original,
                    _assetId: 'abc',
                }),
            ],
        );
        expect(assets).toEqual([
            expect.objectContaining({
                assetId: 'abc',
                url: original,
                displayUrl: thumb,
                name: 'Generated-abc.png',
            }),
        ]);
    });

    it('falls back to the latest user attachment, not assistant history', () => {
        const assets = collectChatImageAssetsForAgent(
            [
                {
                    id: 'u1',
                    role: 'user',
                    content: '用这张',
                    timestamp: 1,
                    files: [userImage('face.png', { _assetId: 'face-1' })],
                } as ChatMessage,
                {
                    id: 'a1',
                    role: 'assistant',
                    content: '',
                    timestamp: 2,
                    files: [userImage('Generated-34.png', { _assetId: 'gen-34' })],
                } as ChatMessage,
            ],
            [],
        );
        expect(assets).toEqual([
            expect.objectContaining({
                assetId: 'face-1',
                name: 'face.png',
            }),
        ]);
    });

    it('keeps earlier user attachments after this-turn files so follow-ups can still cite the character', () => {
        const assets = collectChatImageAssetsForAgent(
            [
                {
                    id: 'u1',
                    role: 'user',
                    content: '图一角色图二风格',
                    timestamp: 1,
                    files: [
                        userImage('character.png', { _assetId: 'char-1' }),
                        userImage('style.png', { _assetId: 'style-1' }),
                    ],
                } as ChatMessage,
            ],
            [userImage('new-style.png', { _assetId: 'style-2' })],
        );
        expect(assets.map((asset) => asset.assetId)).toEqual(['style-2', 'char-1', 'style-1']);
        expect(assets.map((asset) => asset.source)).toEqual(['this_turn', 'history', 'history']);
    });
});

describe('chat B64 send snapshot', () => {
    it('keeps the data URL in the request copy after the source message is scrubbed', () => {
        const dataUrl = 'data:image/jpeg;base64,QUJD';
        const original = [{
            role: 'user',
            content: [
                { type: 'text', text: '分析一下这个画面' },
                { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
            ],
        }];
        const snapshot = snapshotChatApiMessagesForSend(original);
        scrubChatApiMessageInlineImages(original);
        const sent = JSON.parse(JSON.stringify({ messages: snapshot })) as {
            messages: Array<{ content: Array<{ image_url?: { url?: string } }> }>;
        };
        expect(original[0].content[1].image_url.url).toBe('');
        expect(sent.messages[0].content[1].image_url?.url).toBe(dataUrl);
    });
});
