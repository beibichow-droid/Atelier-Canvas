import { isKlingOfficialModel } from '../../../config/klingOfficial';
import {
  googleImageOfficialSupportsVideoInput,
  googleVeoOfficialSupportsReferenceAndExtend,
} from '../../../config/googleOfficialModels';
import { isNanoBanana3FalModel } from '../../../utils/nanoBanana3Fal';
import { useMemo } from 'react';
import type { GenImageVideoNodeInlineProps, ConnectedInputItem } from './types/genImageVideoNodeTypes';
import { isGrok15VideoUiModel, isGeminiOmniFlashCanvasModel, isKlingO3FalFamily, isHappyHorseFalModel, isKlingV4FalModel, isFlux3VideoFalModel, isOminiVideoModel, isMiniMaxH3Model, isMetasoVideoModel, isMiniMaxH3MaxFalModel, isWan30VideoFamily } from "../../../config/api.constants";
import { isVideoUrl } from "../../../utils/image";
import { geminiOmniFlashFalWorkflowAcceptsConnectedVideo, resolveGeminiOmniFlashFalWorkflowMode } from "../../../utils/geminiOmniFlashFal";
import { klingNative4kFalWorkflowAcceptsConnectedVideo, resolveKlingNative4kFalWorkflowMode } from "../../../utils/klingNative4kFal";
import { happyHorseFalWorkflowAcceptsConnectedVideo, resolveHappyHorseFalWorkflowMode } from "../../../utils/happyHorseFal";
import { klingV4FalWorkflowAcceptsConnectedVideo, resolveKlingV4FalWorkflowMode } from "../../../utils/klingV4Fal";
import { flux3FalWorkflowAcceptsConnectedVideo, resolveFlux3FalWorkflowMode } from "../../../utils/flux3VideoFal";
import { mergeConnectedReferenceUrls } from "../../../utils/connectedReferenceStripUtils";
import { getCustomModelConfig } from '../../../config/customModelTemplates';

type Options = Pick<GenImageVideoNodeInlineProps, 'node' | 'getConnectedInputImages' | 'getConnectedInputItems' | 'connections' | 'nodeDirtyVersion'> & { currentModel: string };
/** 仅投影参考素材，不解析资源或写入文档。 */
export function useGenConnectedReferences({ node, currentModel, getConnectedInputImages, getConnectedInputItems, connections, nodeDirtyVersion }: Options) {
    const connectedImages = useMemo<string[]>(() => {
      const filt = (url: string) => {
        if (!url) return false;
        const t = String(url).trim();
        if (!t || t === "undefined" || t === "null") return false;
        return true;
      };
      const grok15Mode = isGrok15VideoUiModel(currentModel)
        ? String(node.settings?.grok15WorkflowMode || "t2v")
        : "";
      const geminiOmniMode = isGeminiOmniFlashCanvasModel(currentModel)
        ? resolveGeminiOmniFlashFalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
            currentModel,
          )
        : "";
      const klingNative4kMode = isKlingO3FalFamily(currentModel)
        ? resolveKlingNative4kFalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const happyHorseMode = isHappyHorseFalModel(currentModel)
        ? resolveHappyHorseFalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const klingV4Mode = isKlingV4FalModel(currentModel)
        ? resolveKlingV4FalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const flux3Mode = isFlux3VideoFalModel(currentModel)
        ? resolveFlux3FalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const veoOfficialAcceptVideo =
        googleVeoOfficialSupportsReferenceAndExtend(currentModel) &&
        String(node.settings?.veoOfficialWorkflowMode || "t2v") === "extend";
      const genImageAcceptsVideo =
        node.type === "gen-image" &&
        (isNanoBanana3FalModel(currentModel) ||
          googleImageOfficialSupportsVideoInput(currentModel));
      // Grok 1.5：常规生产/参考视频只吃图片；视频仅剪辑/扩展接纳
      const grok15AcceptVideo =
        grok15Mode === "edit" || grok15Mode === "extend";
      const geminiOmniAcceptVideo = geminiOmniMode
        ? geminiOmniFlashFalWorkflowAcceptsConnectedVideo(geminiOmniMode)
        : false;
      const klingNative4kAcceptVideo = klingNative4kMode
        ? klingNative4kFalWorkflowAcceptsConnectedVideo(klingNative4kMode)
        : false;
      const happyHorseAcceptVideo = happyHorseMode
        ? happyHorseFalWorkflowAcceptsConnectedVideo(happyHorseMode)
        : false;
      const klingV4AcceptVideo = klingV4Mode
        ? klingV4FalWorkflowAcceptsConnectedVideo(klingV4Mode)
        : false;
      const flux3AcceptVideo = flux3Mode
        ? flux3FalWorkflowAcceptsConnectedVideo(flux3Mode)
        : false;
      const fromConn =
        node.type === "gen-video" &&
        (isKlingOfficialModel(currentModel) || !!getCustomModelConfig(currentModel)?.customProtocol || isOminiVideoModel(currentModel) ||
          isMiniMaxH3Model(currentModel) || isMetasoVideoModel(currentModel) ||
          isMiniMaxH3MaxFalModel(currentModel) ||
          isWan30VideoFamily(currentModel) ||
          isGrok15VideoUiModel(currentModel) ||
          isGeminiOmniFlashCanvasModel(currentModel) ||
          isKlingO3FalFamily(currentModel) ||
          isHappyHorseFalModel(currentModel) ||
          isKlingV4FalModel(currentModel) ||
          isFlux3VideoFalModel(currentModel) ||
          googleVeoOfficialSupportsReferenceAndExtend(currentModel)) &&
        getConnectedInputItems
          ? (getConnectedInputItems(node.id) || [])
              .filter((x) => {
                if (!x?.type) return false;
                if (googleVeoOfficialSupportsReferenceAndExtend(currentModel)) {
                  if (x.type === "image") return !veoOfficialAcceptVideo;
                  if (x.type === "video") return veoOfficialAcceptVideo;
                  return false;
                }
                if (isGrok15VideoUiModel(currentModel)) {
                  if (x.type === "image") return true;
                  if (x.type === "video") return grok15AcceptVideo;
                  return false; // 预设音色走 chips，不接音频文件
                }
                if (isGeminiOmniFlashCanvasModel(currentModel)) {
                  if (x.type === "image") return true;
                  if (x.type === "video") return geminiOmniAcceptVideo;
                  return false;
                }
                if (isKlingO3FalFamily(currentModel)) {
                  if (x.type === "image") return true;
                  if (x.type === "video") return klingNative4kAcceptVideo;
                  return false;
                }
                if (isHappyHorseFalModel(currentModel)) {
                  if (x.type === "image") return true;
                  if (x.type === "video") return happyHorseAcceptVideo;
                  return false;
                }
                if (isKlingV4FalModel(currentModel)) {
                  if (x.type === "image") return true;
                  if (x.type === "video") return klingV4AcceptVideo;
                  return false;
                }
                if (isFlux3VideoFalModel(currentModel)) {
                  if (x.type === "image") return true;
                  if (x.type === "video") return flux3AcceptVideo;
                  return false;
                }
                return (
                  x.type === "image" || x.type === "video" || x.type === "audio"
                );
              })
              .map((x) => String(x.url).trim())
              .filter(filt)
          : getConnectedInputItems
            ? (getConnectedInputItems(node.id) || [])
                .filter(
                  (x) =>
                    node.type !== "gen-image" ||
                    x.type === "image" ||
                    (genImageAcceptsVideo && x.type === "video"),
                )
                .map((x) => String(x.url).trim())
                .filter(filt)
            : (getConnectedInputImages(node.id) || [])
                .map((u) => String(u).trim())
                .filter(
                  (u) =>
                    filt(u) &&
                    (node.type !== "gen-image" || genImageAcceptsVideo || !isVideoUrl(u)),
                );
      const fromSettings = (
        (node.settings?.referenceImages as string[] | undefined) || []
      )
        .map((u) => String(u).trim())
        .filter(
          (u) =>
            filt(u) &&
            (node.type !== "gen-image" || genImageAcceptsVideo || !isVideoUrl(u)),
        );
      const connectionAssetIds = getConnectedInputItems
        ? (getConnectedInputItems(node.id) || [])
            .filter(
              (x) =>
                node.type !== "gen-image" ||
                x.type === "image" ||
                (genImageAcceptsVideo && x.type === "video"),
            )
            .map((x) => x?.assetId)
        : [];
      const order = (node.settings?.inputImageOrder as string[] | undefined)
        ?.map((x) => String(x).trim())
        .filter(Boolean);
      // 连线 + settings 镜像合并：按 URL 身份 / assetId 去重，避免 Agent 双写后出现 1/2 同图
      return mergeConnectedReferenceUrls({
        fromConnections: fromConn,
        fromSettings,
        order,
        connectionAssetIds,
      });
    }, [
      getConnectedInputImages,
      getConnectedInputItems,
      currentModel,
      node.id,
      node.type,
      node.settings?.referenceImages,
      node.settings?.inputImageOrder,
      node.settings?.grok15WorkflowMode,
      node.settings?.geminiOmniFlashWorkflowMode,
      node.settings?.klingNative4kWorkflowMode,
      node.settings?.happyHorseWorkflowMode,
      node.settings?.klingV4FalWorkflowMode,
      node.settings?.flux3WorkflowMode,
      node.settings?.veoOfficialWorkflowMode,
      nodeDirtyVersion,
      connections,
    ]);

    const connectedImageItems = useMemo((): ConnectedInputItem[] => {
      const items = getConnectedInputItems?.(node.id) ?? [];
      const grok15Mode = isGrok15VideoUiModel(currentModel)
        ? String(node.settings?.grok15WorkflowMode || "t2v")
        : "";
      const grok15AcceptVideo =
        grok15Mode === "edit" || grok15Mode === "extend";
      const geminiOmniMode = isGeminiOmniFlashCanvasModel(currentModel)
        ? resolveGeminiOmniFlashFalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
            currentModel,
          )
        : "";
      const geminiOmniAcceptVideo = geminiOmniMode
        ? geminiOmniFlashFalWorkflowAcceptsConnectedVideo(geminiOmniMode)
        : false;
      const klingNative4kMode = isKlingO3FalFamily(currentModel)
        ? resolveKlingNative4kFalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const klingNative4kAcceptVideo = klingNative4kMode
        ? klingNative4kFalWorkflowAcceptsConnectedVideo(klingNative4kMode)
        : false;
      const happyHorseMode = isHappyHorseFalModel(currentModel)
        ? resolveHappyHorseFalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const happyHorseAcceptVideo = happyHorseMode
        ? happyHorseFalWorkflowAcceptsConnectedVideo(happyHorseMode)
        : false;
      const klingV4Mode = isKlingV4FalModel(currentModel)
        ? resolveKlingV4FalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const klingV4AcceptVideo = klingV4Mode
        ? klingV4FalWorkflowAcceptsConnectedVideo(klingV4Mode)
        : false;
      const flux3Mode = isFlux3VideoFalModel(currentModel)
        ? resolveFlux3FalWorkflowMode(
            (node.settings || {}) as Record<string, unknown>,
          )
        : "";
      const veoOfficialAcceptVideo =
        googleVeoOfficialSupportsReferenceAndExtend(currentModel) &&
        String(node.settings?.veoOfficialWorkflowMode || "t2v") === "extend";
      const genImageAcceptsVideo =
        node.type === "gen-image" &&
        (isNanoBanana3FalModel(currentModel) ||
          googleImageOfficialSupportsVideoInput(currentModel));
      const flux3AcceptVideo = flux3Mode
        ? flux3FalWorkflowAcceptsConnectedVideo(flux3Mode)
        : false;
      return items.filter((x) => {
        if (!x?.type) return false;
        if (node.type === "gen-image") {
          return x.type === "image" || (genImageAcceptsVideo && x.type === "video");
        }
        if (googleVeoOfficialSupportsReferenceAndExtend(currentModel)) {
          if (x.type === "image") return !veoOfficialAcceptVideo;
          if (x.type === "video") return veoOfficialAcceptVideo;
          return false;
        }
        if (isGrok15VideoUiModel(currentModel)) {
          if (x.type === "image") return true;
          if (x.type === "video") return grok15AcceptVideo;
          return false;
        }
        if (isGeminiOmniFlashCanvasModel(currentModel)) {
          if (x.type === "image") return true;
          if (x.type === "video") return geminiOmniAcceptVideo;
          return false;
        }
        if (isKlingO3FalFamily(currentModel)) {
          if (x.type === "image") return true;
          if (x.type === "video") return klingNative4kAcceptVideo;
          return false;
        }
        if (isHappyHorseFalModel(currentModel)) {
          if (x.type === "image") return true;
          if (x.type === "video") return happyHorseAcceptVideo;
          return false;
        }
        if (isKlingV4FalModel(currentModel)) {
          if (x.type === "image") return true;
          if (x.type === "video") return klingV4AcceptVideo;
          return false;
        }
        if (isFlux3VideoFalModel(currentModel)) {
          if (x.type === "image") return true;
          if (x.type === "video") return flux3AcceptVideo;
          return false;
        }
        return x.type === "image" || x.type === "video" || x.type === "audio";
      });
    }, [
      getConnectedInputItems,
      connections,
      nodeDirtyVersion,
      node.id,
      node.type,
      currentModel,
      node.settings?.grok15WorkflowMode,
      node.settings?.geminiOmniFlashWorkflowMode,
      node.settings?.klingNative4kWorkflowMode,
      node.settings?.happyHorseWorkflowMode,
      node.settings?.klingV4FalWorkflowMode,
      node.settings?.flux3WorkflowMode,
      node.settings?.veoOfficialWorkflowMode,
    ]);

    return { connectedImages, connectedImageItems };
}
