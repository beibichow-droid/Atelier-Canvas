import { parseCanvasSizeLabel } from '../appPureHelpers';
import { buildHistoryDropNode, buildLocalSkillDropNode, buildMaterialDropNode, buildPoseDropNode } from './assetDropNodes';
import type { AssetDropPayload, AssetDropBindings, AssetDropServices, AssetInsertion, Point } from './assetDropTypes';

/** Async media preparation only; it never writes document/selection state. */
export async function prepareAssetDrop(
    payload: AssetDropPayload, world: Point, read: () => AssetDropBindings, services: AssetDropServices,
    current: () => boolean, signal: AbortSignal, createObjectURL?: (blob: Blob) => string,
): Promise<AssetInsertion | null> {
    if (!current()) return null;
    switch (payload.type) {
        case 'history-item': {
            const drop = await services.history(payload.item, read().nodesRef.current, createObjectURL);
            return drop && current() ? { selection: 'replace', build: (id, nodes) => buildHistoryDropNode(id, payload.item, drop, world, nodes) } : null;
        }
        case 'material-library-asset': {
            const asset = read().materialFolders.find(folder => folder.path === payload.parentPath)?.assets.find(item => item.path === payload.assetPath);
            if (!asset) return null;
            const drop = await services.material(asset);
            if (!current()) return null;
            if (!drop) { services.error('无法读取该素材（本地与云端均不可用）'); return null; }
            const extras = { ...drop.settingsExtras };
            if (asset.kind === 'image' && !parseCanvasSizeLabel(extras.imageSize)) {
                const size = await services.dimensions(drop.content, String(extras._ossRemoteUrl || '').trim(), signal);
                if (!current()) return null;
                if (size) extras.imageSize = `${size.w}×${size.h}`;
            }
            return { selection: 'single', build: id => buildMaterialDropNode(id, asset, { ...drop, settingsExtras: extras }, world) };
        }
        case 'pose-reference': {
            const url = await services.poseUrl(payload);
            if (!url || !current()) return null;
            const prepared = payload.mediaType ? await read().resolvePose(url, payload.title, payload.mediaType) : await read().resolvePose(url, payload.title);
            return current() ? { selection: 'unchanged', build: (id, nodes) => buildPoseDropNode(id, payload.title, prepared, world, nodes) } : null;
        }
        case 'local-skill-image': {
            const drop = await services.localSkill(payload.rootPath, payload.relPath);
            if (!current()) return null;
            if (!drop) { services.error('发送到画布失败'); return null; }
            return { selection: 'single', build: (id, nodes) => buildLocalSkillDropNode(id, drop, world, nodes) };
        }
    }
}
