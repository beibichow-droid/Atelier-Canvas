import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canvasNodeRendererShellSources } from '../canvasNodeRendererShellSources';
import type { CanvasNodeRendererRuntime } from '../canvasNodeRuntime';

describe('节点壳内容域', () => {
    it('只读壳需要的内容域，忽略扁平 stale 字段', () => {
        const document = { connections: [{ id: 'live' }], updateNode: () => undefined } as CanvasNodeRendererRuntime['contentServices']['document'];
        const libraries = { promptLibrary: [{ id: 'live' }] } as CanvasNodeRendererRuntime['contentServices']['libraries'];
        const media = { setLightboxOpen: () => undefined } as CanvasNodeRendererRuntime['contentServices']['media'];
        const presentation = { isDark: true, view: { x: 1, y: 2, zoom: 3 } } as CanvasNodeRendererRuntime['contentServices']['presentation'];
        const interaction = { selectedNodeId: 'live', connectingSource: 'a' } as CanvasNodeRendererRuntime['contentServices']['interaction'];
        const sources = canvasNodeRendererShellSources({
            contentServices: { document, libraries, media, presentation, interaction } as CanvasNodeRendererRuntime['contentServices'],
        } as CanvasNodeRendererRuntime);
        expect(sources.document).toBe(document);
        expect(sources.libraries).toBe(libraries);
        expect(sources.media).toBe(media);
        expect(sources.presentation).toBe(presentation);
        expect(sources.interaction).toBe(interaction);
        expect(sources.presentation.isDark).toBe(true);
        expect(sources.interaction.selectedNodeId).toBe('live');
        expect(sources.document.connections).toEqual([{ id: 'live' }]);
    });
    it('壳接线读内容域，NodeContent 收 contentServices', () => {
        const renderer = readFileSync(resolve(__dirname, '../CanvasNodeRenderer.tsx'), 'utf8');
        const source = readFileSync(resolve(__dirname, '../canvasNodeRendererShellSources.ts'), 'utf8');
        expect(renderer).toContain('canvasNodeRendererShellSources');
        expect(renderer).toContain('contentServices={runtime.contentServices}');
        expect(renderer).not.toContain('contentProps');
        expect(renderer).not.toContain('content.isDark');
        expect(renderer).not.toContain('content.selectedNodeId');
        expect(source).not.toContain('createContext');
        expect(source).not.toContain('setNodes');
        expect(source).not.toContain("from '../../App'");
    });
});
