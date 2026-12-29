import { expect, it, vi } from 'vitest';
import { roleCases, roleReferenceOutput, roleSnapshot, syncRoleSource, ROLE_SOURCE_ID } from './roleSource';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases, sourceUrl } from './inspirationLibrary';
import { buildScriptCanvasNodes } from '../../app/studioShell/scriptWriterCanvasSend';

const fetch = vi.hoisted(() => vi.fn());
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: fetch }));

it('loads every bundled role with its turnaround image, prompt and negative constraints', async () => {
    const { items } = await roleSnapshot();
    expect(items.length).toBeGreaterThanOrEqual(71);
    expect(new Set(items.map(item => item.id)).size).toBe(items.length);
    for (const item of items) {
        const slug = item.id.split(':')[1];
        expect(item.referenceImage?.image).toBe(`https://img.nopree.com/assets/${slug}.jpg`);
        expect(item.images[0]).toMatch(new RegExp(`^https://img\\.nopree\\.com/assets/${slug}\\.`));
        expect(item.prompt).toContain('反向约束：');
        expect(item.url).toBe(`https://role.nopree.com/roles/${slug}/`);
    }
    const library = emptyLibrary(); library.snapshots[ROLE_SOURCE_ID] = { items, syncedAt: 1 };
    expect(filterInspirationCases(library, { model: '角色参考', source: ROLE_SOURCE_ID, tag: '女性', query: '', favorites: false }).length).toBeGreaterThan(0);
    expect(sourceUrl(DEFAULT_SOURCES.find(source => source.format === 'role')!)).toBe('https://role.nopree.com/roles/');
});

it('rejects images from other hosts and sends a 16:9 reference to the canvas', () => {
    const row = { id: 'Nr-a000001', slug: 'nr-a000001', kindLabel: '人物', country: '中国', gender: '男性', style: '写实', prompt: 'turnaround', negative: 'no logo',
        image: 'https://img.nopree.com/assets/nr-a000001.jpg?w=960', original: 'https://img.nopree.com/assets/nr-a000001.jpg', tags: ['短发'] };
    expect(() => roleCases({ items: [{ ...row, original: 'https://evil.example/nr-a000001.jpg' }] })).toThrow();
    const [item] = roleCases({ items: [row] });
    expect(item.tags).toEqual(['人物', '中国', '男性', '写实', '短发']);
    expect(roleReferenceOutput(item)).toMatchObject({ category: '角色参考', ratio: '16:9', referenceImage: row.original, prompt: 'turnaround\n\n反向约束：\nno logo' });
    let n = 0;
    const [node] = buildScriptCanvasNodes([roleReferenceOutput(item)], [], () => `n${n++}`).nodes;
    expect({ width: node.width, height: node.height, ratio: node.settings?.ratio, content: node.content }).toEqual({ width: 400, height: 225, ratio: '16:9', content: row.original });
});

it('keeps the previous snapshot when the API fails', async () => {
    fetch.mockResolvedValueOnce(new Response('', { status: 503 }));
    await expect(syncRoleSource(new AbortController().signal)).rejects.toThrow('HTTP 503');
});
