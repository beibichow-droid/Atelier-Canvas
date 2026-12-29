import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { studioGenerationDraft, type StudioGenerationDraft } from './studioGeneration';
import StudioGenerationPage from './StudioGenerationPage';

const music: ApiConfig = { id: 'suno-v6', provider: 'Suno V6', modelName: 'suno-v6', type: 'Music', key: '', url: '' };

function submitButton(patch: Partial<StudioGenerationDraft>, loading = false) {
    const draft = { ...studioGenerationDraft(music), ...patch };
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => key.startsWith('qiaodoumayi_generation_session:') ? 'submit-test'
            : key.startsWith('qiaodoumayi_generation_draft:') ? JSON.stringify(draft) : null,
    });
    const document = createGenerationDocumentSession();
    const html = renderToStaticMarkup(createElement(StudioGenerationPage, {
        nodes: [], connections: [], history: [], models: [music], loading, document,
        setNodes: () => {}, setConnections: () => {}, generate: () => {},
    }));
    return html.match(/<button[^>]*class="sg-submit"[^>]*>/)?.[0];
}

afterEach(() => vi.unstubAllGlobals());

describe('generation submit availability', () => {
    it('allows instrumental music from a style without requiring lyrics or a description', () => {
        expect(submitButton({ lyricMode: 'instrumental', musicTags: 'Jazz', prompt: '' })).not.toContain('disabled');
    });
    it('keeps empty music and loading records disabled', () => {
        expect(submitButton({ lyricMode: 'instrumental', musicTags: '', prompt: '' })).toContain('disabled');
        expect(submitButton({ lyricMode: 'auto', prompt: '' })).toContain('disabled');
        expect(submitButton({ lyricMode: 'instrumental', musicTags: 'Jazz', prompt: '' }, true)).toContain('disabled');
    });
});
