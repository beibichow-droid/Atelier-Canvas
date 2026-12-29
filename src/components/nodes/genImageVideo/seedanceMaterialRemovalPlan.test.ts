import { describe, expect, it } from 'vitest';
import { seedanceMaterialRemovalPlan as plan } from './seedanceMaterialRemovalPlan';
import type { CanvasNode, Connection } from '../../../types';
import type { SeedanceMaterialItem } from './types/genImageVideoNodeTypes';
const material: SeedanceMaterialItem = { id: 'seedance-conn-source-0', type: 'image', name: 'ref', url: 'blob:shared' };
const node: CanvasNode = { id: 'target', type: 'gen-video', x: 0, y: 0, width: 100, height: 100,
    settings: { custom: 1, seedanceMaterials: [material] } };
const edge: Connection = { id: 'edge', from: 'source', to: 'target' };
describe('reference removal plan', () => {
    it('removes incoming edge and dismisses its material without mutating inputs', () => {
        expect(plan(node, [edge], material)).toEqual({ connectionId: 'edge', settings: {
            custom: 1, seedanceMaterials: [], seedanceDismissedMaterialIds: [material.id] } });
        expect(node.settings?.seedanceMaterials).toHaveLength(1);
    });
    it('falls back to source identity when incoming order changes', () => {
        expect(plan(node, [{ ...edge, id: 'other', from: 'other' }, edge], material).connectionId).toBe('edge');
    });
    it('does not remove a different input kind', () => {
        expect(plan(node, [{ ...edge, inputType: 'veo_start' }], material).connectionId).toBeUndefined();
    });
    it('does not duplicate dismissed IDs', () => {
        const dismissed = [material.id];
        const result = plan({ ...node, settings: { ...node.settings, seedanceDismissedMaterialIds: dismissed } }, [], material);
        expect(result.settings.seedanceDismissedMaterialIds).toBe(dismissed);
    });
    it('detaches local material without issuing a connection or resource deletion', () => {
        const local = { ...material, id: 'local' };
        const result = plan({ ...node, settings: { seedanceMaterials: [local, material] } }, [edge], local);
        expect(result).toEqual({ connectionId: undefined, settings: { seedanceMaterials: [material] } });
    });
});
