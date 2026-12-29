import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const exists = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: (...args: unknown[]) => exists(...args) }));

import { batchedPathExists, resetBatchedPathExistsForTests } from '../batchedPathExists';

describe('batchedPathExists', () => {
    beforeEach(() => {
        invoke.mockReset();
        exists.mockReset();
        resetBatchedPathExistsForTests();
    });

    it('merges checks from the same tick into one IPC call and dedupes paths', async () => {
        invoke.mockImplementation(async (_cmd: string, args: { paths: string[] }) =>
            args.paths.map((p) => p !== 'D:/c/missing.png'));
        const results = await Promise.all([
            batchedPathExists('D:/c/a.png'),
            batchedPathExists('D:/c/missing.png'),
            batchedPathExists('D:/c/a.png'),
        ]);
        expect(results).toEqual([true, false, true]);
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(invoke).toHaveBeenCalledWith('manifest_db_paths_exist', { paths: ['D:/c/a.png', 'D:/c/missing.png'] });
        expect(exists).not.toHaveBeenCalled();
    });

    it('falls back to per-path exists when the batch command is missing, and stays on fallback', async () => {
        invoke.mockRejectedValue(new Error('Command manifest_db_paths_exist not found'));
        exists.mockImplementation(async (p: string) => p === 'x');
        expect(await Promise.all([batchedPathExists('x'), batchedPathExists('y')])).toEqual([true, false]);
        expect(await batchedPathExists('x')).toBe(true);
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(exists).toHaveBeenCalledTimes(3);
    });
});
