import { describe, expect, it, vi } from 'vitest';
import type { MaterialLibraryFolder } from '../../config/materialLibrary';
import { refreshMaterialLibraries } from './refreshMaterialLibraries';

function setup() {
    const folders: MaterialLibraryFolder[] = [];
    const ports = { clearRolePreviews: vi.fn(), clearPreviews: vi.fn(),
        scan: vi.fn(async (): Promise<MaterialLibraryFolder[] | undefined> => folders),
        isCurrent: vi.fn(() => true), syncRoles: vi.fn(async (_folders: MaterialLibraryFolder[]) => true) };
    return { ports, folders };
}
describe('material library refresh consumption', () => {
    it('retains cleanup → scan → ownership → sync order and the exact folders', async () => {
        const { ports, folders } = setup(); await refreshMaterialLibraries(ports);
        expect(ports.syncRoles).toHaveBeenCalledExactlyOnceWith(folders);
        const order = [ports.clearRolePreviews, ports.clearPreviews, ports.scan, ports.isCurrent, ports.syncRoles]
            .map(mock => mock.mock.invocationCallOrder[0]);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });
    it('does not interpret a failed or canceled scan as an empty library', async () => {
        const { ports } = setup(); ports.scan.mockResolvedValueOnce(undefined); await refreshMaterialLibraries(ports);
        expect(ports.syncRoles).not.toHaveBeenCalled(); expect(ports.isCurrent).not.toHaveBeenCalled();
    });
    it('checks ownership again after awaiting the scan, before synchronizing roles', async () => {
        const { ports } = setup(); ports.isCurrent.mockReturnValueOnce(false); await refreshMaterialLibraries(ports);
        expect(ports.syncRoles).not.toHaveBeenCalled();
    });
    it('propagates sync errors for the existing caller error policy', async () => {
        const { ports } = setup(); ports.syncRoles.mockRejectedValueOnce(new Error('role failure'));
        await expect(refreshMaterialLibraries(ports)).rejects.toThrow('role failure');
    });
});
