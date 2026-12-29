import { expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { GEMINI_WEB_IMAGE_MODELS } from '../../config/geminiWebModels';
import { CODEX_IMAGE_MODEL_ID } from '../../utils/codexCanvasGeneration';
import { assembleCanvasModelCatalog } from './canvasModelCatalog';

function cfg(partial: Partial<ApiConfig> & Pick<ApiConfig, 'id' | 'type'>): ApiConfig {
    return {
        provider: 'Test',
        modelName: partial.id,
        key: '',
        url: 'https://example.test',
        enabled: true,
        ...partial,
    };
}

const identity = <T>(items: T[]) => items;

it('drops jimeng-cli models on web and keeps them in Tauri', () => {
    const apiConfigs = [
        cfg({ id: 'gpt-image-1', type: 'Image' }),
        cfg({ id: 'jimeng-cli-5.0', type: 'Image' }),
        cfg({ id: 'chat-1', type: 'Chat' }),
    ];
    const web = assembleCanvasModelCatalog(apiConfigs, {
        filterModels: identity,
        filterModelListDisplay: identity,
        showHiddenModelsInGenNodes: false,
        isTauri: false,
        globalBaseUrl: 'https://ai.example',
    });
    expect(web.chatApiConfigs.map((c) => c.id)).not.toContain('jimeng-cli-5.0');
    expect(web.chatApiConfigs.map((c) => c.id)).toContain('chat-1');

    expect(web.genNodeApiConfigs.some(model => model.id.startsWith('gemini-web-image:'))).toBe(false);
    const tauri = assembleCanvasModelCatalog(apiConfigs, {
        filterModels: identity,
        filterModelListDisplay: identity,
        showHiddenModelsInGenNodes: false,
        isTauri: true,
        globalBaseUrl: 'https://ai.example',
    });
    expect(tauri.chatApiConfigs.map((c) => c.id)).toContain('jimeng-cli-5.0');
    expect(tauri.genNodeApiConfigs).toEqual(expect.arrayContaining(GEMINI_WEB_IMAGE_MODELS));
    expect(tauri.chatApiConfigs.some(model => model.id.startsWith('gemini-web-image:'))).toBe(false);
});

it('keeps fal / official / jimeng in gen-node catalogs', () => {
    const apiConfigs = [
        cfg({ id: 'nano-banana-fal', type: 'Image' }),
        cfg({ id: 'official-img', type: 'Image', provider: '官方渠道' }),
        cfg({ id: 'jimeng-cli-4.0', type: 'Image' }),
        cfg({ id: 'keep-img', type: 'Image' }),
        cfg({ id: 'keep-chat', type: 'Chat' }),
    ];
    const catalog = assembleCanvasModelCatalog(apiConfigs, {
        filterModels: identity,
        filterModelListDisplay: identity,
        showHiddenModelsInGenNodes: false,
        isTauri: true,
        globalBaseUrl: 'https://ai.example',
    });
    const genIds = catalog.genNodeApiConfigs.map((c) => c.id);
    expect(genIds).toEqual(expect.arrayContaining([
        'keep-img',
        'nano-banana-fal',
        'official-img',
        'jimeng-cli-4.0',
        CODEX_IMAGE_MODEL_ID,
    ]));
    expect(catalog.chatApiConfigs.map((c) => c.id)).toEqual(
        expect.arrayContaining(['nano-banana-fal', 'official-img', 'jimeng-cli-4.0', 'keep-chat']),
    );
    expect(catalog.expandImageConfigs.map((c) => c.id)).toContain('keep-img');
    expect(catalog.expandImageConfigs.map((c) => c.id)).toContain('nano-banana-fal');
    expect(catalog.expandImageConfigs.map((c) => c.id)).toContain('official-img');
    expect(catalog.expandImageConfigs.map((c) => c.id)).toContain('jimeng-cli-4.0');
    expect(catalog.visibleImageConfigs.every((c) => c.type === 'Image')).toBe(true);
    expect(catalog.expandImageConfigs.every((c) => c.type === 'Image')).toBe(true);
});

it('applies list-display hiding before gen-node merge unless uncommon models are shown', () => {
    const apiConfigs = [
        cfg({ id: 'hidden-img', type: 'Image' }),
        cfg({ id: 'keep-img', type: 'Image' }),
    ];
    const hideHidden = <T extends { id: string }>(items: T[]) => items.filter((c) => c.id !== 'hidden-img');
    const hidden = assembleCanvasModelCatalog(apiConfigs, {
        filterModels: identity,
        filterModelListDisplay: hideHidden,
        showHiddenModelsInGenNodes: false,
        isTauri: true,
        globalBaseUrl: 'https://ai.example',
    });
    expect(hidden.genNodeApiConfigs.map((c) => c.id)).not.toContain('hidden-img');

    const shown = assembleCanvasModelCatalog(apiConfigs, {
        filterModels: identity,
        filterModelListDisplay: hideHidden,
        showHiddenModelsInGenNodes: true,
        isTauri: true,
        globalBaseUrl: 'https://ai.example',
    });
    expect(shown.genNodeApiConfigs.map((c) => c.id)).toContain('hidden-img');
});

it('keeps 即梦 CLI in expand catalogs even when marked 不常用', () => {
    const apiConfigs = [
        cfg({ id: 'keep-img', type: 'Image' }),
        cfg({ id: 'jimeng-cli-4.0', type: 'Image' }),
    ];
    const hideCli = <T extends { id: string }>(items: T[]) => items.filter((c) => c.id !== 'jimeng-cli-4.0');
    const catalog = assembleCanvasModelCatalog(apiConfigs, {
        filterModels: identity,
        filterModelListDisplay: hideCli,
        showHiddenModelsInGenNodes: false,
        isTauri: true,
        globalBaseUrl: 'https://ai.example',
    });
    expect(catalog.genNodeApiConfigs.map((c) => c.id)).not.toContain('jimeng-cli-4.0');
    expect(catalog.agentApiConfigs.map((c) => c.id)).not.toContain('jimeng-cli-4.0');
    expect(catalog.expandImageConfigs.map((c) => c.id)).toContain('jimeng-cli-4.0');
});
