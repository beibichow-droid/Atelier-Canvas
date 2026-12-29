import type { CanvasNode } from '../../../../types';
import type { ColorAdjustParams } from '../../../../utils/colorAdjustProcessor';
import type { LutColorState } from '../../../../utils/lutProcessor';
import type { createInputMediaCommands } from '../media/createInputMediaCommands';
import { mediaIdentity } from '../media/mediaDocument';

type Kind = 'color' | 'lut';
type PersistedResult = { assetId: string; displayUrl: string } | null;
export type InputImageColorSources = {
    localCacheOriginalUrl?: string | null;
    baseImageSafeSrc?: string;
    canvasSourceImageUrl?: string;
    displayContent?: string;
    lutColorSourceUrl?: string;
    originalContent?: string;
};
export type InputImageColorResult = { kind: Kind; storedContent: string; displayUrl: string; localDisplayUrl?: string };
export type InputImageColorIO = {
    store: (url: string) => Promise<string>;
    persist: (kind: Kind, nodeId: string, url: string) => Promise<PersistedResult>;
    original: (node: CanvasNode) => Promise<string>;
    thumbnail: (id: string, url: string) => Promise<void>;
    resultId: () => string;
    release: (url: string) => void;
    warn: (message: string, error: unknown) => void;
};
export type InputImageColorPorts = {
    node: CanvasNode;
    mediaCommands: ReturnType<typeof createInputMediaCommands>;
    sources: InputImageColorSources;
    colorOpen: boolean;
    lutOpen: boolean;
    publishResult: (result: InputImageColorResult) => void;
    closeColor: () => void;
    closeLut: () => void;
};

/** Captured source/checkpoint belong to the panel render, including work done inside the panel before onApply. */
export function createInputImageColorCommands(get: () => InputImageColorPorts & { scope: object }, io: InputImageColorIO) {
    return {
        capture(source: CanvasNode, sources: InputImageColorSources, scope: object) {
            const media = get().mediaCommands, identity = mediaIdentity(source);
            const checkpoint = media.session.checkpoint(), lease = media.session.lease();
            const open = (kind: Kind) => lease() && get().scope === scope && (kind === 'color' ? get().colorOpen : get().lutOpen);
            const sourceCurrent = (kind: Kind) => open(kind) && mediaIdentity(get().node) === identity;
            const close = (kind: Kind) => kind === 'color' ? get().closeColor() : get().closeLut();
            const saveDraft = async (kind: Kind, draft?: ColorAdjustParams | LutColorState) => {
                if (!sourceCurrent(kind)) return;
                const task = media.session.begin();
                if (draft) {
                    const result = await media.commitGuarded(source, { valid: () => task.valid() && open(kind) }, {
                        settings: kind === 'color' ? { colorAdjustDraft: draft } : { lutColorDraft: draft },
                    }, { mediaChange: false });
                    if (!result.node || !open(kind)) return;
                }
                close(kind);
            };
            const apply = async (kind: Kind, state: ColorAdjustParams | LutColorState, resultDataUrl: string) => {
                if (!checkpoint.valid() || !sourceCurrent(kind)) return;
                const task = media.session.begin();
                const valid = () => task.valid() && open(kind);
                const beforeCommit = () => valid() && mediaIdentity(get().node) === identity;
                let persisted: PersistedResult = null, mayBeShared = false;
                try {
                    let storedContent = resultDataUrl;
                    try { storedContent = await io.store(resultDataUrl); }
                    catch (error) { if (beforeCommit()) io.warn('调色结果写入 contentStore 失败，回退 data URL', error); }
                    if (!beforeCommit()) return;
                    persisted = await io.persist(kind, source.id, resultDataUrl);
                    if (!beforeCommit()) return;
                    const displayUrl = kind === 'lut' ? persisted?.displayUrl ?? resultDataUrl : resultDataUrl;
                    let original: string;
                    if (kind === 'color') {
                        original = sources.localCacheOriginalUrl || await io.original(source) || sources.baseImageSafeSrc ||
                            String(source.settings?.colorAdjustOriginal || '') || sources.canvasSourceImageUrl || sources.displayContent || '';
                    } else {
                        original = sources.lutColorSourceUrl || sources.originalContent || String(source.settings?.lutColorOriginal || '') ||
                            String(source.settings?.colorAdjustOriginal || '');
                    }
                    if (!beforeCommit()) return;
                    const thumbId = kind === 'lut' ? persisted?.assetId ?? io.resultId() : undefined;
                    if (thumbId) {
                        // A result-owned key cannot overwrite a newer image's node-ID thumbnail while decoding.
                        try { await io.thumbnail(thumbId, displayUrl); }
                        catch (error) { if (beforeCommit()) io.warn('LUT 缩略图更新失败', error); }
                    }
                    if (!beforeCommit()) return;
                    mayBeShared = true;
                    const receipt = await media.commitGuarded(source, { valid }, {
                        content: storedContent,
                        ...(kind === 'lut' ? { thumbnailUrl: displayUrl } : {}),
                        settings: {
                            colorAdjust: undefined, colorAdjustDraft: undefined,
                            colorAdjustOriginal: kind === 'color' ? original : undefined,
                            colorAdjustHideCompare: kind === 'color' ? true : undefined,
                            colorAdjustLocalAssetId: kind === 'color' ? persisted?.assetId : undefined,
                            lutColor: kind === 'lut' ? state : undefined, lutColorDraft: undefined,
                            lutColorOriginal: kind === 'lut' ? original : undefined,
                            lutColorLocalAssetId: kind === 'lut' ? persisted?.assetId : undefined,
                            ...(persisted ? { _localCacheAssetId: persisted.assetId, _assetId: persisted.assetId,
                                _contentAssetId: persisted.assetId, _blobUrl: persisted.displayUrl,
                                ...(kind === 'lut' ? { _canvasDisplayPreviewUrl: persisted.displayUrl, _useCanvasPreviewDisplay: true,
                                    _thumbnailAssetId: thumbId } : {}) } : {}),
                        },
                    });
                    mayBeShared = receipt.applied !== false;
                    if (!receipt.node || !valid() || mediaIdentity(get().node) !== mediaIdentity(receipt.node)) return;
                    get().publishResult({ kind, storedContent, displayUrl, localDisplayUrl: persisted?.displayUrl });
                    close(kind);
                } catch (error) { if (beforeCommit()) io.warn('调色结果应用失败', error); }
                finally { if (!mayBeShared && persisted?.displayUrl) io.release(persisted.displayUrl); }
            };
            return {
                onColorApply: (params: ColorAdjustParams, url: string) => apply('color', params, url),
                onLutApply: (state: LutColorState, url: string) => apply('lut', state, url),
                onColorClose: (draft?: ColorAdjustParams) => { void saveDraft('color', draft); },
                onLutClose: (draft?: LutColorState) => { void saveDraft('lut', draft); },
            };
        },
    };
}
