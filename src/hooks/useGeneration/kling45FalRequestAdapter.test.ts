import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { buildKling45FalRequest, pickKling45FalDraft } from './kling45FalRequestAdapter';

const baseUrl = 'https://gateway.invalid';
const prefix = `${baseUrl}/fal/kling/v4.5-preview`;
const start = 'https://img.invalid/first.png';
const end = 'https://img.invalid/last.png';
const node = (settings: CanvasNode['settings'] = {}, id = 'target') => ({
    id, type: 'gen-video', settings: { model: 'kling-4.5-preview-fal', ...settings },
}) as CanvasNode;
const request = (options: Partial<Parameters<typeof buildKling45FalRequest>[0]>) => buildKling45FalRequest({
    node: node(), baseUrl, prompt: '', refImages: [], getConnectedImageForInput: () => null, ...options,
});

describe('Kling 4.5 Preview requests', () => {
    it('uses the documented defaults, integer bounds, auto duration and text-only ratios', async () => {
        expect(await request({ prompt: '  河面  ' })).toEqual({
            endpoint: `${prefix}/text-to-video`,
            payload: { prompt: '河面', duration: 10, resolution: '1080p', aspect_ratio: '16:9' },
        });
        expect((await request({ prompt: '山', node: node({ duration: '3s', resolution: '480p', ratio: '3:4' }) })).payload)
            .toEqual({ prompt: '山', duration: 3, resolution: '480p', aspect_ratio: '3:4' });
        expect((await request({ prompt: '云', node: node({ duration: '自适应', ratio: 'Auto' }) })).payload)
            .toMatchObject({ duration: null, aspect_ratio: 'auto' });
        expect((await request({ baseUrl: 'https://soonstudio.ai', prompt: '山' })).endpoint)
            .toBe('https://api.soonstudio.ai/fal/kling/v4.5-preview/text-to-video');
        await expect(request({})).rejects.toThrow('提示词');
        await expect(request({ prompt: 'a'.repeat(26000) + '风'.repeat(11001) })).rejects.toThrow('过长');
    });

    it('does not require an image prompt and maps both references without aspect_ratio', async () => {
        expect(await request({ refImages: [start] })).toEqual({
            endpoint: `${prefix}/image-to-video`, payload: { start_image_url: start, duration: 10, resolution: '1080p' },
        });
        expect((await request({ node: node({ duration: '45s', resolution: '480P' }),
            prompt: '@1 到 @图片2', refImages: [start, end] })).payload).toEqual({
            prompt: '@image_1 到 @image_2', start_image_url: start, end_image_url: end, duration: 45, resolution: '480p',
        });
        await expect(request({ refImages: [start, end, start] })).rejects.toThrow('两张');
        await expect(request({ refImages: ['https://cdn.invalid/video.mp4'] })).rejects.toThrow('仅支持图片');
    });

    it('keeps an end-only connection in the end slot', async () => {
        const frames = node({ veoFramesMode: true });
        const result = await request({ node: frames, prompt: '@1', refImages: [end],
            getConnectedImageForInput: (_, port) => port === 'veo_end' ? end : null });
        expect(result.payload).toEqual({ prompt: '@image_2', end_image_url: end, duration: 10, resolution: '1080p' });
        await expect(request({ node: frames, prompt: '风' })).rejects.toThrow('首帧或尾帧');
    });

    it('converts only by ID, preferring the explicit ID, then the connected draft, then this node', async () => {
        const expiresAt = Date.now() + 100000;
        const draft = pickKling45FalDraft({ data: [{ output: { draft_id: 'source', draft_expires_at: expiresAt } }] });
        expect(draft).toEqual({ id: 'source', expiresAt });
        const settings = { kling45FalDraftMode: true, kling45FalDraft: { id: 'own' } };
        const connected = { nodes: [node({ kling45FalDraft: draft }, 'source')],
            connections: [{ id: 'edge', from: 'source', to: 'target' }] };
        expect(await request({ node: node(settings), prompt: 'ignored', refImages: [start] }))
            .toEqual({ endpoint: `${prefix}/draft-to-video`, payload: { draft_id: 'own' } });
        expect((await request({ node: node(settings), ...connected })).payload).toEqual({ draft_id: 'source' });
        expect((await request({ node: node({ ...settings, kling45FalDraftInput: '  manual  ' }), ...connected })).payload)
            .toEqual({ draft_id: 'manual' });
        await expect(request({ node: node({ kling45FalDraftMode: true }) })).rejects.toThrow('草稿 ID');
        await expect(request({ node: node({ ...settings, kling45FalDraft: { id: 'expired', expiresAt: 1 } }) })).rejects.toThrow('过期');
    });
});
