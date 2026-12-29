import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { collectOmniCanvasMediaRefs, resolveOmniFrameUrls } from './omniCanvasMediaRefs';

it('classifies ports, strip order, and meta leftovers; frames mode skips the strip', () => {
    const meta = new Map([
        ['https://cdn.invalid/a.png', { type: 'image' as const }],
        ['https://cdn.invalid/miss.mp4', { type: 'video' as const }],
        ['https://cdn.invalid/miss.mp3', { type: 'audio' as const }],
    ]);
    const refs = collectOmniCanvasMediaRefs({
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.mp4'],
        refMetaByRawUrl: meta,
        videoPortRef: 'https://cdn.invalid/port.mp4',
        audioPortRef: 'https://cdn.invalid/port.mp3',
    });
    expect(refs.videoUrlsRaw).toEqual([
        'https://cdn.invalid/port.mp4',
        'https://cdn.invalid/b.mp4',
        'https://cdn.invalid/miss.mp4',
    ]);
    expect(refs.audioUrlsRaw).toEqual([
        'https://cdn.invalid/port.mp3',
        'https://cdn.invalid/miss.mp3',
    ]);
    expect(refs.imageUrlsRaw).toEqual(['https://cdn.invalid/a.png']);

    expect(collectOmniCanvasMediaRefs({
        framesMode: true,
        refImages: ['https://cdn.invalid/a.png'],
        videoPortRef: 'https://cdn.invalid/port.mp4',
    })).toEqual({ imageUrlsRaw: [], videoUrlsRaw: [], audioUrlsRaw: [] });
});

it('does not add audio from a missing port, and keeps connection order', () => {
    const refs = collectOmniCanvasMediaRefs({
        refImages: ['img-a', 'img-b'],
        videoPortRef: 'vid-1',
    });
    expect(refs.audioUrlsRaw).toEqual([]);
    expect(refs.imageUrlsRaw).toEqual(['img-a', 'img-b']);
    expect(refs.videoUrlsRaw).toEqual(['vid-1']);
});

it('uses start/end ports first and only fills from the strip in frames mode', () => {
    expect(resolveOmniFrameUrls({
        framesMode: false,
        refImages: ['a', 'b'],
        startPort: null,
        endPort: null,
    })).toEqual({ startFrameRaw: '', endFrameRaw: '' });

    expect(resolveOmniFrameUrls({
        framesMode: true,
        refImages: ['a', 'b'],
    })).toEqual({ startFrameRaw: 'a', endFrameRaw: 'b' });

    expect(resolveOmniFrameUrls({
        framesMode: true,
        refImages: ['a', 'b'],
        startPort: 'start',
        endPort: 'end',
    })).toEqual({ startFrameRaw: 'start', endFrameRaw: 'end' });
});

it('collector stays protocol-only; host wires Wan 3.0 API', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/omniCanvasMediaRefs.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain("from '../../App'");
    const host = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(host).toContain('collectOmniCanvasMediaRefs');
    expect(host).toContain('resolveOmniFrameUrls');
    expect(host).not.toMatch(/const pushUnique = \(list: string\[\], u: string\) => \{/);
});
