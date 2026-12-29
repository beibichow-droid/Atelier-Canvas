import { beforeEach, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => new Map<string, string>());
vi.mock('@tauri-apps/plugin-fs', () => ({
    exists: vi.fn(async (path: string) => files.has(path.replace(/\\/g, '/'))),
    readTextFile: vi.fn(async (path: string) => {
        const content = files.get(path.replace(/\\/g, '/'));
        if (content === undefined) throw new Error('unreadable');
        return content;
    }),
}));
import { readTextFile } from '@tauri-apps/plugin-fs';
import { loadHarnessProjectVisualContext } from '../harnessProjectVisual';

beforeEach(() => { vi.clearAllMocks(); files.clear(); });

it('refreshes edited files and isolates projects without reading indexed images', async () => {
    files.set('C:/a/DESIGN.md', '暖色，保持红色外套');
    files.set('C:/a/REFERENCES.md', '| 岛主 | 角色 | 角色/岛主/正面.png | 外形 | 已确认 |');
    files.set('C:/b/DESIGN.md', '冷色，蓝色制服');
    const first = await loadHarnessProjectVisualContext('C:/a');
    expect(first).toContain('保持红色外套');
    expect(first).toContain('角色/岛主/正面.png');
    files.set('C:/a/DESIGN.md', '中性色，保持黑色外套');
    const updated = await loadHarnessProjectVisualContext('C:/a');
    expect(updated).toContain('保持黑色外套');
    expect(updated).not.toContain('保持红色外套');
    const other = await loadHarnessProjectVisualContext('C:/b');
    expect(other).toContain('蓝色制服');
    expect(other).not.toContain('角色/岛主/正面.png');
    expect(vi.mocked(readTextFile).mock.calls.map(([path]) => String(path).replace(/\\/g, '/')))
        .toEqual(['C:/a/DESIGN.md', 'C:/a/REFERENCES.md', 'C:/a/DESIGN.md', 'C:/a/REFERENCES.md', 'C:/b/DESIGN.md']);
});

it('bounds long documents and leaves the full files available for on-demand reads', async () => {
    files.set('C:/a/DESIGN.md', '红'.repeat(7000) + 'TAIL');
    files.set('C:/a/REFERENCES.md', Array.from({ length: 200 }, (_, i) => `asset-${i}`).join('\n'));
    const result = await loadHarnessProjectVisualContext('C:/a');
    expect(result).toContain('红'.repeat(6000));
    expect(result).not.toContain('红'.repeat(6001));
    expect(result).not.toContain('TAIL');
    expect(result).toContain('asset-159');
    expect(result).not.toContain('asset-160');
    expect(result).toContain('offset/limit');
    expect(files.get('C:/a/DESIGN.md')).toHaveLength(7004);
});

it('does not create missing files and distinguishes unreadable files from missing ones', async () => {
    const empty = await loadHarnessProjectVisualContext('C:/empty');
    expect(empty).toContain('尚未创建');
    expect(readTextFile).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
    files.set('C:/a/DESIGN.md', 'exists');
    vi.mocked(readTextFile).mockRejectedValueOnce(new Error('denied'));
    const failed = await loadHarnessProjectVisualContext('C:/a');
    expect(failed).toContain('暂时无法读取；不要当作不存在或覆盖');
    expect(failed).toContain('【参考资产索引：REFERENCES.md】尚未创建');
});
