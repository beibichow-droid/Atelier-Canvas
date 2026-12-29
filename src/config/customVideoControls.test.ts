import { afterEach, describe, expect, it } from 'vitest';
import { importCustomMediaExample } from './customMediaImport';
import { applyCustomVideoControls, resolveCustomVideoControls } from './customVideoControls';
import { syncCustomModelTemplates } from './customModelTemplates';
import { getRatiosForModel, supportsStartEndFrames } from './api.constants';
import { resolveVideoToolbarParamOptions } from '../utils/genVideoSettingsParams';
import { listVideoGenModeOptions, prepareGenVideoModeChange } from '../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { isGenVideoFramesMode, resolveFramesInputTypeForGenVideo } from '../utils/genVideoFramesConnection';
import { buildCustomMediaRequest } from '../hooks/useGeneration/customMediaRequest';
import { normalizeGenVideoModelSelection } from '../components/nodes/genImageVideo/normalizeGenVideoModelSelection';
import type { ApiConfig } from './api.types';
import type { CanvasNode } from '../types';

const config = (): ApiConfig => ({ id: 'custom-video-controls', isCustom: true, enabled: true, type: 'Video', provider: '我的站点',
    modelName: 'wan3.0-video', url: 'https://my-gateway.test', key: 'fixture', canvasUiTemplateId: 'wan-3.0',
    customProtocol: importCustomMediaExample(JSON.stringify({ model: 'wan3.0-video', input: { prompt: 'sample',
        media: [{ type: 'reference_image', url: 'https://example.com/image' }, { type: 'reference_video', url: 'https://example.com/video' }] },
        parameters: { ratio: '16:9', resolution: '720P', duration: 5, audio: true, prompt_extend: true }, workspace: 'mine' })).protocol });
afterEach(() => syncCustomModelTemplates([]));

describe('custom video canvas controls', () => {
    it('shows all three modes and audio for the typed schema, without needing a UI mapping', () => {
        const c = config(); c.canvasUiTemplateId = ''; syncCustomModelTemplates([c]);
        expect(listVideoGenModeOptions(c.id).map(o => o.value)).toEqual(['first', 'frames', 'reference']);
        expect(resolveVideoToolbarParamOptions(c.id, {})).toMatchObject({ customMode: 'reference', showGenMode: true, showAudio: true, audioEnabled: true, audioField: 'customVideoAudio' });
        expect(supportsStartEndFrames(c.id)).toBe(true);
    });
    it('uses the same controls to build different bodies after saving node settings', async () => {
        const c = config(); c.customProtocol!.path = '/workspace/render';
        c.customProtocol!.poll = { path: '/workspace/tasks/{id}', method: 'GET', taskIdPath: 'id', statusPath: 'state', successValues: ['READY'], failureValues: ['FAIL'] };
        syncCustomModelTemplates([c]);
        const original = JSON.stringify(c);
        for (const mode of ['first', 'frames', 'reference']) {
            const settings = JSON.parse(JSON.stringify({ ...prepareGenVideoModeChange(c.id, {}, mode).settings, customVideoAudio: false, promptExtend: false }));
            const updated = applyCustomVideoControls(c.customProtocol!, settings);
            expect(updated.poll).toEqual(c.customProtocol!.poll);
            const built = await buildCustomMediaRequest({ protocol: c.customProtocol!, baseUrl: c.url, modelName: c.modelName, settings,
                prompt: 'real prompt', ratio: '9:16', resolution: '1080P', duration: '10s', refImages: ['start', 'end'], refVideos: ['movie'] },
                { getBlob: async () => new Blob(), toDataUrl: async () => '', toRemoteUrl: async url => `https://assets.test/${url}` });
            expect(built.endpoint).toBe('https://my-gateway.test/workspace/render');
            expect(built.payload).toMatchObject({ model: 'wan3.0-video', workspace: 'mine', parameters: { ratio: '9:16', resolution: '1080P', duration: 10, audio: false, prompt_extend: false } });
            expect((built.payload as any).input.media.map((item: any) => item.type)).toEqual(mode === 'first' ? ['first_frame'] : mode === 'frames' ? ['first_frame', 'last_frame'] : ['reference_image', 'reference_image', 'reference_video']);
            expect(resolveVideoToolbarParamOptions(c.id, settings)).toMatchObject({ customMode: mode, audioEnabled: false });
        }
        expect(JSON.stringify(c)).toBe(original);
    });
    it('routes first-frame connections to one slot and frames to two, then restores reference mode', () => {
        const c = config(); syncCustomModelTemplates([c]);
        for (const mode of ['first', 'frames', 'reference']) {
            const node = { id: 'target', type: 'gen-video', settings: { model: c.id, ...prepareGenVideoModeChange(c.id, {}, mode).settings } } as CanvasNode;
            expect(isGenVideoFramesMode(node)).toBe(mode !== 'reference');
            expect(resolveFramesInputTypeForGenVideo({ targetNode: node, connections: [{ id: 'c', from: 'image', to: 'target', inputType: 'veo_start' }] })).toBe(mode === 'first' ? 'veo_start' : mode === 'frames' ? 'veo_end' : 'default');
        }
    });
    it('reuses mapped ratios without replacing custom paths or inventing unsupported controls', () => {
        const c = config(); c.customProtocol!.body = { prompt: '$prompt', ratio: '$ratio' }; syncCustomModelTemplates([c]);
        expect(getRatiosForModel(c.id)).toEqual(getRatiosForModel('wan-3.0'));
        expect(listVideoGenModeOptions(c.id)).toEqual([]);
        expect(resolveVideoToolbarParamOptions(c.id, {})).toMatchObject({ showGenMode: false, showAudio: false });
    });
    it('preserves provider boolean spelling and false defaults', () => {
        const c = config(); c.customProtocol!.body = { input: { prompt: '$prompt' }, options: { generate_audio: false, enable_prompt_expansion: false } };
        expect(resolveCustomVideoControls(c.customProtocol)).toMatchObject({ audioEnabled: false, promptExtendEnabled: false });
        expect(applyCustomVideoControls(c.customProtocol!, { customVideoAudio: true, promptExtend: true }).body).toEqual({ input: { prompt: '$prompt' }, options: { generate_audio: true, enable_prompt_expansion: true } });
    });
    it('restores mode/audio per model and uses schema defaults for a new node', () => {
        const c = config(); syncCustomModelTemplates([c]);
        const fresh: Record<string, unknown> = {};
        normalizeGenVideoModelSelection(fresh, c.id);
        expect(fresh).toMatchObject({ customVideoMode: 'reference', veoFramesMode: false, customVideoAudio: true, promptExtend: true });
        normalizeGenVideoModelSelection(fresh, c.id, { customVideoMode: 'frames', customVideoAudio: false, promptExtend: false });
        expect(fresh).toMatchObject({ customVideoMode: 'frames', veoFramesMode: true, customVideoAudio: false, promptExtend: false });
    });
});
