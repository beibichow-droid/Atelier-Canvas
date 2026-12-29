import { afterEach, expect, it, vi } from 'vitest';
import { getSystemMemoryInfo } from '../largeDataProcessor';
const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it('does not repeatedly invoke missing native APIs from the browser memory monitor', async () => {
    vi.stubGlobal('window', {});
    const error = vi.spyOn(console, 'error');
    for (let i = 0; i < 10; i++) expect((await getSystemMemoryInfo()).total_memory_gb).toBe(0);
    expect(invoke).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
});

it('still reads memory through an available native bridge', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke: () => {} } });
    invoke.mockResolvedValueOnce({ total_memory_gb: 32 });
    expect((await getSystemMemoryInfo()).total_memory_gb).toBe(32);
    expect(invoke).toHaveBeenCalledWith('get_system_memory_info');
});
