import type { InputImageNodeProps } from "../inputImageNodeTypes";
import { useLayoutEffect, useRef } from "react";
import type { HistoryItem } from "../../../../types";
import { useInputImageMediaCommands } from "../media/useInputImageMediaCommands";
import { generateId } from "../../../../utils/helpers";
import { buildUrlOnlyNodePatch, OSS_REMOTE_URL_SETTING_KEY, OSS_THUMBNAIL_URL_SETTING_KEY, uploadGlobalMaterialFile } from "../../../../utils/globalOssMaterial";
import { getEditImageCommittedLocalAssetId } from "../../../../utils/editImageHistoryLocalCache";
import { getBlobFromUrl } from "../../../../hooks/useGeneration/helpers";
import { isGlobalOssUploadEnabled } from "../../../../utils/mediaHostingOss";
import { scheduleHistoryThumbnailSave } from "../../../../utils/scheduleHistoryThumbnailSave";
import { type EditImageLayerRecord } from "./editImageDomain";

type Ports = Pick<InputImageNodeProps, 'node' | 'setHistory'> & {
    generateIdProp?: () => string;
    mediaCommands: ReturnType<typeof useInputImageMediaCommands>;
};
const compositeIO = {
    read: getBlobFromUrl, uploadEnabled: isGlobalOssUploadEnabled, upload: uploadGlobalMaterialFile,
    thumbnail: scheduleHistoryThumbnailSave,
    async persist(id: string, blob: Blob, valid: () => boolean) {
        const { localCacheManager } = await import('../../../../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (!valid()) return;
        if (localCacheManager.isAvailable()) await localCacheManager.saveAsset(id, blob, blob.type || 'image/png');
        const { assetStore } = await import('../../../../utils/assetStore');
        if (valid()) await assetStore.saveBlobAsset(id, blob, '');
    },
};
export function createEditImageCompositeCommands({ node, setHistory, generateIdProp, mediaCommands }: Ports, io = compositeIO, owner: { current: object | null } = { current: null }) {
    const captured = mediaCommands.session.checkpoint();
  const appendEditImageCompositeToHistory = async (
      committed: {
        displayRef: string;
        remoteUrl?: string;
        thumbnailUrl?: string;
        isOssBacked: boolean;
      assetId?: string;
      },
      meta: { prompt: string; width?: number; height?: number; blob?: Blob },
      valid: () => boolean,
    ) => {
      if (!setHistory || !generateIdProp || !valid()) return;
      const historyId = generateIdProp();
      const displayUrl = committed.isOssBacked
        ? committed.thumbnailUrl || committed.displayRef
        : committed.displayRef;
      const finishedAt = Date.now();
      const compositeAssetId = committed.assetId || getEditImageCommittedLocalAssetId(node.id);
      const historyItem: HistoryItem = {
        id: historyId,
        type: "image",
        url: displayUrl,
        originalUrl: committed.remoteUrl || committed.displayRef,
        prompt: meta.prompt,
        time: new Date().toLocaleTimeString(),
        timestamp: finishedAt,
        status: "completed",
        progress: 100,
        modelName: committed.isOssBacked
          ? `${meta.prompt} · 云端备份`
          : meta.prompt,
        sourceNodeId: node.id,
        width: meta.width,
        height: meta.height,
        ...(committed.isOssBacked
          ? {
              ossUploaded: true,
              _globalOssUrlOnly: true,
              _ossRemoteUrl: committed.remoteUrl || committed.displayRef,
              _ossThumbnailUrl: committed.thumbnailUrl || committed.displayRef,
              thumbnailUrl: committed.thumbnailUrl || committed.displayRef,
            }
          : {
              _assetId: compositeAssetId,
            }),
      };
      const guardedHistory: typeof setHistory = update => setHistory(previous => !valid() ? previous :
        typeof update === 'function' ? update(previous) : update);
      guardedHistory((prev) => {
        const top = prev[0];
        const sameUrl =
          top?.sourceNodeId === node.id &&
          (top.originalUrl === historyItem.originalUrl ||
            top.url === historyItem.url);
        const samePrompt = top?.prompt === historyItem.prompt;
        if (sameUrl && samePrompt) return prev;
        return [historyItem, ...prev];
      });
      if (!committed.isOssBacked && meta.blob) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            io.thumbnail(historyId, reader.result, guardedHistory);
          }
        };
        reader.readAsDataURL(meta.blob);
      } else if (committed.isOssBacked && displayUrl.startsWith("http")) {
        io.thumbnail(historyId, displayUrl, guardedHistory);
      }
    };

  const commitEditImageCompositePreview = async (params: {
      contentRef: string;
      blob?: Blob;
      layers: EditImageLayerRecord[];
      width?: number;
      height?: number;
      historyPrompt?: string;
    }): Promise<{
      displayRef: string;
      remoteUrl?: string;
      thumbnailUrl?: string;
      isOssBacked: boolean;
      assetId?: string;
    } | undefined> => {
      if (!captured.valid()) return;
      const operation = {}; owner.current = operation;
      const task = { valid: () => captured.valid() && owner.current === operation };
      if (!task.valid()) return;
      const {
        contentRef,
        layers,
        width,
        height,
        historyPrompt = "改图合成",
      } = params;
      let blob = params.blob;
      if (!blob) {
        blob = await io.read(contentRef, { compressForApi: false });
      }
      if (!task.valid()) return;
      const compositeAssetId = `${getEditImageCommittedLocalAssetId(node.id)}_${generateId()}`;
      const filename = `${node.nodeName || "改图合成"}-${Date.now()}.png`;
      const imageSize =
        width && height
          ? `${width}×${height}`
          : (node.settings?.imageSize as string | undefined);

      if (io.uploadEnabled()) {
        const file = new File([blob], filename, {
          type: blob.type || "image/png",
        });
        const result = await io.upload(file);
        if (!task.valid()) return;
        const patch = buildUrlOnlyNodePatch(result, {
          hasCustomSize: (node.settings as Record<string, unknown> | undefined)
            ?.hasCustomSize as boolean | undefined,
        });
        const patchSettings = patch.settings as Record<string, unknown>;
        const patchContent = String(
          patch.content ||
            patchSettings[OSS_REMOTE_URL_SETTING_KEY] ||
            contentRef,
        );
        const receipt = await mediaCommands.commitGuarded(node, task, {
          settings: {
            editImageLayers: layers,
            editImageCommittedPreview: patchContent,
            editImageCommittedOssRemote:
              patchSettings[OSS_REMOTE_URL_SETTING_KEY] || patchContent,
            ...patchSettings,
            imageSize,
            mediaType: "image",
            editImageToolActive: undefined, suppressHoverUi: undefined,
          },
        }, { mediaChange: false });
        if (!receipt.node || !task.valid()) return;
        const committed = {
          displayRef: patchContent,
          remoteUrl: String(
            patchSettings[OSS_REMOTE_URL_SETTING_KEY] || patchContent,
          ),
          thumbnailUrl:
            typeof patchSettings[OSS_THUMBNAIL_URL_SETTING_KEY] === "string"
              ? String(patchSettings[OSS_THUMBNAIL_URL_SETTING_KEY])
              : undefined,
          isOssBacked: true,
        };
        await appendEditImageCompositeToHistory(committed, {
          prompt: historyPrompt,
          width,
          height,
          blob,
        }, task.valid);
        return committed;
      }

      const receipt = await mediaCommands.commitGuarded(node, task, {
        settings: {
          editImageLayers: layers,
          editImageCommittedPreview: contentRef,
          editImageCommittedLocalAssetId: compositeAssetId,
          editImageCommittedOssRemote: undefined,
          imageSize,
          mediaType: "image",
          editImageToolActive: undefined, suppressHoverUi: undefined,
        },
      }, { mediaChange: false });
      if (!receipt.node || !task.valid()) return;
      try { await io.persist(compositeAssetId, blob, task.valid); } catch { /* Existing best-effort local cache. */ }
      if (!task.valid()) return;
      const committed = {
        displayRef: contentRef,
        isOssBacked: false,
        assetId: compositeAssetId,
      };
      await appendEditImageCompositeToHistory(committed, {
        prompt: historyPrompt,
        width,
        height,
        blob,
      }, task.valid);
      return committed;
    };

    return { commitEditImageCompositePreview };
}

export function useEditImageCompositeCommands(ports: Ports, io = compositeIO) {
    const owner = useRef<object | null>(null);
    let captured: ReturnType<typeof createEditImageCompositeCommands> | undefined;
    useLayoutEffect(() => { captured = createEditImageCompositeCommands(ports, io, owner); });
    return {
        commitEditImageCompositePreview: (...args: Parameters<ReturnType<typeof createEditImageCompositeCommands>['commitEditImageCompositePreview']>) =>
            captured?.commitEditImageCompositePreview(...args) ?? Promise.resolve(undefined),
    };
}
