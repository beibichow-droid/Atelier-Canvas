/**
 * Phase3-A：模型素材传输层统一入口。
 * 存储模式见 canvasStorageMode；传输模式见 apiAssetTransportMode。
 */

export type {
    CanvasStorageMode,
    ApiAssetTransportMode,
    ModelAssetInputType,
    ModelAssetCapability,
    PrepareAssetPurpose,
    PrepareAssetForModelOptions,
    PreparedModelAsset,
    TemporaryOssUploadResult,
    ManifestTemporaryOssRestore,
} from './types';

export {
    getApiAssetTransportMode,
    setApiAssetTransportMode,
    resolveEffectiveApiAssetTransportMode,
    isApiAssetTransportMode,
    API_ASSET_TRANSPORT_MODE_STORAGE_KEY,
    API_ASSET_TRANSPORT_MODE_CHANGED_EVENT,
} from './apiAssetTransportMode';

export {
    lookupModelAssetCapability,
    listModelAssetCapabilities,
    listUnmigratedModelCapabilities,
    listMigratedModelCapabilities,
    getModelAssetInputType,
} from './modelAssetCapability';

export { prepareAssetForModel, materializePreparedAssetBlob } from './prepareAssetForModel';

export {
    MAX_INLINE_BASE64_SIZE,
    MAX_INLINE_BASE64_DATA_URL_CHARS,
    InlineBase64TooLargeError,
    assertInlineBase64Allowed,
    assertInlineBase64DataUrlAllowed,
    dataUrlCharLimitForByteSize,
} from './base64Limits';

export {
    isTemporaryOssUploadResult,
    createTemporaryOssUploadResult,
    isTemporaryOssExpired,
    shouldRejectTemporaryOssForDisplay,
    canUseTemporaryOssForApiSubmit,
    readManifestTemporaryOssRestore,
    toManifestTemporaryOssRestore,
    cleanupTemporaryOssUpload,
    DEFAULT_TEMPORARY_OSS_TTL_MS,
} from './temporaryOssAsset';

export * from './transports';

export {
    appendReferenceImagesViaPrepare,
} from './appendReferenceImages';
export type { ReferenceImageResolveHints } from './appendReferenceImages';
