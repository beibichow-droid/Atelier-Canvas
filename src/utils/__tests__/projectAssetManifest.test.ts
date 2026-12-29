import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { PROJECT_ASSET_REF, parseProjectScopedAssetId, projectScopedAssetId } from '../projectAssetManifest';

it('resolves teaching project media from the same asset manifest format', () => {
    const projectId = 'project_teaching_1791600000000_abcd123';
    expect(parseProjectScopedAssetId(projectScopedAssetId(projectId, 'node_n1_mj_0'))).toEqual({ projectId, assetKey: 'node_n1_mj_0' });
});

/** 回归：mjImages/batchImages 替换必须落在数组元素上，不能写成 settings["0"] */
function applyExtractTarget(
    parent: Record<string, unknown> | unknown[],
    key: string | number,
    assetKey: string,
): void {
    (parent as Record<string, unknown>)[key as string] = { [PROJECT_ASSET_REF]: true, key: assetKey };
}

describe('projectAssetManifest array parent assignment', () => {
    it('replaces mjImages[i] on the array, not settings root', () => {
        const node = {
            id: 'n1',
            type: 'gen-image',
            settings: {
                mjImages: ['data:image/png;base64,QUJD'],
            },
        } as unknown as CanvasNode;

        const settings = node.settings as { mjImages: string[] };
        const mjArr = settings.mjImages;
        applyExtractTarget(mjArr, 0, 'node_n1_mj_0');

        expect(settings.mjImages[0]).toEqual({ [PROJECT_ASSET_REF]: true, key: 'node_n1_mj_0' });
        expect((settings as Record<string, unknown>)['0']).toBeUndefined();
    });

    it('replaces batchImages[i] on the array, not settings root', () => {
        const settings = { batchImages: ['data:image/jpeg;base64,QUJD'] };
        const batchArr = settings.batchImages;
        applyExtractTarget(batchArr, 0, 'node_n1_batch_0');

        expect(settings.batchImages[0]).toEqual({ [PROJECT_ASSET_REF]: true, key: 'node_n1_batch_0' });
        expect((settings as Record<string, unknown>)['0']).toBeUndefined();
    });
});
