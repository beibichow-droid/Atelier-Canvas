import type { CanvasNode } from '../../../../types';
import { withInputImageAudioStripLayout } from '../../../../utils/inputImageAudioStrip';
import { OSS_REMOTE_URL_SETTING_KEY, OSS_THUMBNAIL_URL_SETTING_KEY, OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY } from '../../../../utils/ossNodeSettingsKeys';

/** Media identity reset policy, independent of React and IO. Explicit undefined removes old fields. */
export function planInputImageMediaChange(node: CanvasNode, updates: Partial<CanvasNode>): Partial<CanvasNode> {
    const prevContent = typeof node.content === "string" ? node.content : "";
    const nextContent =
      typeof updates.content === "string" ? updates.content : prevContent;
    const contentChanged =
      updates.content !== undefined && nextContent !== prevContent;

    let merged: Partial<CanvasNode> = { ...updates };
    if (contentChanged) {
      const incoming = ((merged.settings as Record<string, unknown>) ||
        {}) as Record<string, unknown>;
      const baseSettings = {
        ...(node.settings || {}),
        ...incoming,
      } as Record<string, unknown>;
      const hasIncomingOssRemote =
        typeof incoming[OSS_REMOTE_URL_SETTING_KEY] === "string" &&
        String(incoming[OSS_REMOTE_URL_SETTING_KEY]).trim().length > 0;
      const hasIncomingOssThumb =
        typeof incoming[OSS_THUMBNAIL_URL_SETTING_KEY] === "string" &&
        String(incoming[OSS_THUMBNAIL_URL_SETTING_KEY]).trim().length > 0;
      const preserveOssUrlOnly = Boolean(incoming[OSS_URL_ONLY_MODE_KEY]);
      const preserveOssFields =
        preserveOssUrlOnly || hasIncomingOssRemote || hasIncomingOssThumb;
      const prevSt = (node.settings || {}) as Record<string, unknown>;
      const prevLocalAssetId = String(
        prevSt._localCacheAssetId || prevSt._assetId || "",
      ).trim();
      const topLevelAssetId = String(
        updates._contentAssetId ||
          (updates as { _localCacheAssetId?: string })._localCacheAssetId ||
          "",
      ).trim();
      const spreadLocalAssetId = String(
        incoming._localCacheAssetId || incoming._assetId || "",
      ).trim();
      const assetIdExplicitlyUpdated =
        topLevelAssetId.length > 0 ||
        (Object.prototype.hasOwnProperty.call(
          incoming,
          "_localCacheAssetId",
        ) &&
          String(incoming._localCacheAssetId || "").trim() !==
            prevLocalAssetId) ||
        (Object.prototype.hasOwnProperty.call(incoming, "_assetId") &&
          String(incoming._assetId || "").trim() !== prevLocalAssetId);
      const localCacheAssetId =
        topLevelAssetId ||
        (assetIdExplicitlyUpdated ? spreadLocalAssetId : "");
      const hasIncomingLocalAsset =
        localCacheAssetId.length > 0 && !preserveOssFields;
      // 换图时 ...node.settings 会带上旧预览；若不清除，本地缓存展示层仍绑旧图，灯箱却读新 content
      const incomingPreviewUrl = String(
        incoming._canvasDisplayPreviewUrl || "",
      ).trim();
      const prevPreviewUrl = String(
        prevSt._canvasDisplayPreviewUrl || "",
      ).trim();
      const hasFreshCanvasPreview =
        Object.prototype.hasOwnProperty.call(
          incoming,
          "_canvasDisplayPreviewUrl",
        ) &&
        incomingPreviewUrl.length > 0 &&
        incomingPreviewUrl !== prevPreviewUrl;
      const keepLocalUploadPreview =
        preserveOssFields &&
        (incomingPreviewUrl.startsWith("blob:") ||
          incomingPreviewUrl.startsWith("data:image") ||
          prevPreviewUrl.startsWith("blob:") ||
          prevPreviewUrl.startsWith("data:image"));
      const keepCanvasPreview = hasFreshCanvasPreview || keepLocalUploadPreview;
      const nextCanvasPreview = incomingPreviewUrl || prevPreviewUrl;
      const staleCanvasDisplayReset: Record<string, unknown> = {
        _canvasDisplayPreviewUrl: keepCanvasPreview
          ? nextCanvasPreview
          : undefined,
        _useCanvasPreviewDisplay: keepCanvasPreview
          ? incoming._useCanvasPreviewDisplay !== false
          : undefined,
        _dropPreviewPending: keepCanvasPreview
          ? incoming._dropPreviewPending
          : undefined,
        _historySelectedThumbUrl: undefined,
        _thumbnailAssetId:
          hasIncomingLocalAsset &&
          typeof incoming._thumbnailAssetId === "string" &&
          String(incoming._thumbnailAssetId).trim()
            ? String(incoming._thumbnailAssetId).trim()
            : undefined,
      };
      merged = {
        ...merged,
        // 轻壳优先读 node.thumbnailUrl；换图后旧缩略图会导致与主预览不一致
        thumbnailUrl: Object.prototype.hasOwnProperty.call(
          updates,
          "thumbnailUrl",
        )
          ? updates.thumbnailUrl
          : undefined,
        _contentAssetId: preserveOssFields
          ? undefined
          : hasIncomingLocalAsset
            ? localCacheAssetId
            : undefined,
        settings: preserveOssFields
          ? {
              ...baseSettings,
              ...staleCanvasDisplayReset,
              _assetId: undefined,
              _contentAssetId: undefined,
              _localCacheAssetId: undefined,
              _blobUrl: undefined,
              [OSS_UPLOADING_SETTING_KEY]: false,
              mediaRevision: (Number(baseSettings.mediaRevision) || 0) + 1,
            }
          : hasIncomingLocalAsset
            ? {
                ...baseSettings,
                ...staleCanvasDisplayReset,
                _localCacheAssetId: localCacheAssetId,
                _assetId: localCacheAssetId,
                _contentAssetId: String(
                  incoming._contentAssetId || localCacheAssetId,
                ).trim(),
                _blobUrl:
                  typeof incoming._blobUrl === "string"
                    ? incoming._blobUrl
                    : undefined,
                [OSS_REMOTE_URL_SETTING_KEY]: undefined,
                [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
                [OSS_URL_ONLY_MODE_KEY]: undefined,
                [OSS_UPLOADING_SETTING_KEY]: undefined,
                mediaRevision: (Number(baseSettings.mediaRevision) || 0) + 1,
              }
            : {
                ...baseSettings,
                ...staleCanvasDisplayReset,
                _assetId: undefined,
                _contentAssetId: undefined,
                _localCacheAssetId: undefined,
                _blobUrl: undefined,
                _localOriginalUrlHint: undefined,
                [OSS_REMOTE_URL_SETTING_KEY]: undefined,
                [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
                [OSS_URL_ONLY_MODE_KEY]: undefined,
                [OSS_UPLOADING_SETTING_KEY]: undefined,
                mediaRevision: (Number(baseSettings.mediaRevision) || 0) + 1,
              },
      };
    }

    return withInputImageAudioStripLayout(merged, node);
}
