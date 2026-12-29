import React from "react";
import type { CanvasNode } from "../../../../types";
import { useEditLayerHistory } from "../layerHistory/useEditLayerHistory";
import { publishEditImageResult, failEditImageResult } from "../editResult/editResultPublication";
import { executeEditImage } from "../../../../app/generation/editImage/editImageExecution";
import { defaultEditImageExecutionIO } from "../../../../app/generation/editImage/defaultEditImageExecutionIO";
import { useEditImageTask } from "../../../../app/generation/editImage/useEditImageTask";
import { createEditImageStartPlan, publishEditImageStart } from "../../../../app/generation/editImage/editImageStart";
import type { ApiConfig } from "../../../../config/api.types";
import { invalidateLazyContentCacheForRef } from "../../../../hooks/useLazyContent";

import { type CropSelection } from "../../CropSelectOverlay";
import { expandPromptReferenceTags } from "../../../../utils/referenceStripAtTag";
import { extractGenNodePromptFromContentEditable } from "../../../../utils/genNodePromptContentEditable";
import { isGlobalOssUploadEnabled } from "../../../../utils/mediaHostingOss";
import { scheduleHistoryThumbnailSave } from "../../../../utils/scheduleHistoryThumbnailSave";
import { isEditImageRefReplaceIntent } from "./editImageDomain";
import { resolveEditImageUiResolution } from "../utils/inputImageEditImageHelpers";
import type { InputImageNodeProps } from '../inputImageNodeTypes';
type Options = Pick<InputImageNodeProps, 'documentSession' | 'runEditImage' | 'setNodes' | 'setConnections' | 'setHistory' | 'nodes' | 'node'> & {
    isEditingImage: boolean; generateIdProp?: () => string; originalContent?: string; displayContent?: string;
    apiConfigs: ApiConfig[]; editImageModelId: string; editImageMode: 'whole' | 'region';
    editImageRegionConfirmed: boolean; editImageSelection: CropSelection | null;
    actualImageSize: { width: number; height: number }; claimEditTask: ReturnType<typeof useEditImageTask>['claim'];
    setEditImageError: (error: string | null) => void; getEraserModelDisplayName: (config: ApiConfig) => string;
    editImagePromptRef: React.RefObject<HTMLDivElement>; editImagePrompt: string; editImageAllRefs: string[];
    editImageRatio: string; editImageResolution: string; isEditImageGpt2SizeToolbar: boolean;
    editImagePlatformGroup: string; resolveEditImageMediaForApi: (url: string) => Promise<string>;
    editResultSourceRef: React.MutableRefObject<CanvasNode>;
    editLayerHistory: Pick<ReturnType<typeof useEditLayerHistory>, 'append'>;
    setSelectedEditLayerId: (id: string) => void; setIsEditImageToolOpen: (open: boolean) => void;
};
/** Captures the request at dispatch; document tasks intentionally survive a node-shell unmount. */
export async function runInputImageEdit({
    documentSession, isEditingImage, runEditImage, setNodes, setConnections, generateIdProp,
    originalContent, displayContent, apiConfigs, editImageModelId, editImageMode, editImageRegionConfirmed,
    editImageSelection, actualImageSize, claimEditTask, setEditImageError, getEraserModelDisplayName,
    editImagePromptRef, editImagePrompt, editImageAllRefs, node, editImageRatio, editImageResolution,
    isEditImageGpt2SizeToolbar, nodes, setHistory, editImagePlatformGroup, resolveEditImageMediaForApi,
    editResultSourceRef, editLayerHistory, setSelectedEditLayerId, setIsEditImageToolOpen
}: Options, executionIO = defaultEditImageExecutionIO) {
    const editDocumentLease = documentSession?.lease();
    const isCurrentEditDocument = () => !editDocumentLease || editDocumentLease.isCurrent();
    if (!isCurrentEditDocument()) return;
    if (isEditingImage) return;
    if (!runEditImage) {
      setEditImageError("当前版本未接入改图生成能力，请刷新后重试");
      return;
    }
    if (!setNodes || !setConnections || !generateIdProp) {
      setEditImageError("无法创建改图结果节点，请刷新画布后重试");
      return;
    }
    const sourceUrlRaw = originalContent || displayContent;
    if (!sourceUrlRaw) {
      setEditImageError("没有可用于改图的图片内容");
      return;
    }
    const config = apiConfigs.find(
      (c) => c.id === editImageModelId && c.type === "Image",
    );
    if (!config) {
      setEditImageError("未找到可用的图片模型配置");
      return;
    }

    const isRegionMode =
      editImageMode === "region" &&
      editImageRegionConfirmed &&
      editImageSelection &&
      editImageSelection.width >= 8 &&
      editImageSelection.height >= 8 &&
      actualImageSize.width > 0;

    const documentTask = claimEditTask(isRegionMode && editImageSelection ? editImageSelection : null);
    if (!documentTask) return;
    let historyId = '';
    let previewNodeId: string | null = null;
    const startedAt = Date.now();
    try {
      setEditImageError(null);
      const modelName = getEraserModelDisplayName(config);
      // contentEditable 有短防抖；点击发送 / Ctrl+Enter 时直接读取 DOM，避免最后几个字或刚插入的 pill 丢失。
      const promptSnapshot = (
        editImagePromptRef.current
          ? extractGenNodePromptFromContentEditable(editImagePromptRef.current)
          : editImagePrompt
      ).trim();
      const promptForApi = expandPromptReferenceTags(
        promptSnapshot,
        editImageAllRefs.map(() => ({ type: "image" as const })),
      );
      const nodeSettings = (node.settings || {}) as Record<string, unknown>;
      let ratioSnapshot = editImageRatio || "Auto";
      let resolutionSnapshot =
        editImageResolution ||
        resolveEditImageUiResolution(editImageModelId) ||
        "Auto";

      if (isEditImageGpt2SizeToolbar) {
        ratioSnapshot = String(
          nodeSettings.gptImage2AspectRatio ||
            nodeSettings.ratio ||
            ratioSnapshot,
        );
        resolutionSnapshot = String(
          nodeSettings.gptImage2Resolution ||
            nodeSettings.resolution ||
            resolutionSnapshot,
        );
      }
      historyId = generateIdProp();
      const effectivePrompt =
        promptSnapshot || (isRegionMode ? "局部改图" : "自然改图");

      const startPlan = createEditImageStartPlan({
        source: node, nodes: nodes || [], historyId, startedAt, region: Boolean(isRegionMode),
        modelId: editImageModelId, modelName, prompt: effectivePrompt, rawPrompt: promptSnapshot,
        ratio: ratioSnapshot, resolution: resolutionSnapshot,
      }, generateIdProp);
      previewNodeId = startPlan.preview?.id ?? null;
      publishEditImageStart(startPlan, { valid: isCurrentEditDocument, keepAllHistory: isGlobalOssUploadEnabled(),
        setHistory, setNodes, setConnections });

      const result = await executeEditImage({
        source: sourceUrlRaw, refs: editImageAllRefs, prompt: promptForApi, config,
        ratio: ratioSnapshot, resolution: resolutionSnapshot, platformGroup: editImagePlatformGroup,
        settings: nodeSettings, historyId, nodeId: node.id,
        region: isRegionMode && editImageSelection ? {
          selection: editImageSelection, naturalWidth: actualImageSize.width, naturalHeight: actualImageSize.height,
          replaceTargetWithRefs: isEditImageRefReplaceIntent(promptSnapshot, editImageAllRefs.length),
        } : undefined,
      }, { ...executionIO, run: runEditImage, resolveMedia: resolveEditImageMediaForApi },
      isCurrentEditDocument, (progress) => {
        documentTask.progress(progress);
        setHistory?.(previous => !isCurrentEditDocument() ? previous :
          previous.map(item => item.id === historyId ? { ...item, progress } : item));
      });
      if (!result || !isCurrentEditDocument()) return;
      const { resolved, width: probedW, height: probedH, ratio, bounds } = result;
      publishEditImageResult({
        valid: isCurrentEditDocument, now: Date.now, generateId: generateIdProp,
        currentSource: () => editResultSourceRef.current, setNodes, setHistory,
        appendLayer: editLayerHistory.append, selectLayer: setSelectedEditLayerId,
        thumbnail: scheduleHistoryThumbnailSave, invalidate: invalidateLazyContentCacheForRef,
      }, {
        historyId, startedAt, source: node, previewNodeId, prompt: effectivePrompt,
        modelName, modelId: editImageModelId, rawPrompt: promptSnapshot,
        ratio, resolution: resolutionSnapshot,
        bounds, width: probedW, height: probedH,
      }, resolved);

      if (!isRegionMode && documentTask.current()) {
        setIsEditImageToolOpen(false);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!isCurrentEditDocument()) return;
      setEditImageError(msg);
      if (historyId) failEditImageResult({ valid: isCurrentEditDocument, setNodes, setHistory },
        { historyId, previewNodeId, startedAt }, msg);
    } finally {
      documentTask.release();
    }
}
