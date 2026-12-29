import type { CanvasNode, Connection } from '../../../types';
import type { SeedanceMaterialItem } from './types/genImageVideoNodeTypes';
import { parseSeedanceConnMaterialId } from './utils/seedanceMaterialUtils';

/** 移除的是文档引用；共享 URL 和缓存资产不归素材条销毁。 */
export function seedanceMaterialRemovalPlan(node: CanvasNode, connections: Connection[], material: SeedanceMaterialItem) {
    const isConnection = material.id.startsWith('seedance-conn-');
    let connectionId: string | undefined;
    if (isConnection) {
        const meta = parseSeedanceConnMaterialId(material.id);
        if (meta) {
            const incoming = connections.filter(c => c.to === node.id && (!c.inputType || c.inputType === 'default'));
            const indexed = incoming[meta.idx];
            connectionId = (indexed?.from === meta.fromId ? indexed : incoming.find(c => c.from === meta.fromId))?.id;
        }
    }
    const materials = (node.settings?.seedanceMaterials as SeedanceMaterialItem[] | undefined) || [];
    const settings: NonNullable<CanvasNode['settings']> = { ...node.settings,
        seedanceMaterials: materials.filter(item => item.id !== material.id) };
    if (isConnection) {
        const dismissed = (node.settings?.seedanceDismissedMaterialIds as string[] | undefined) || [];
        if (!dismissed.includes(material.id)) settings.seedanceDismissedMaterialIds = [...dismissed, material.id];
    }
    return { connectionId, settings };
}
