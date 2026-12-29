import { useEffect, useMemo, useState } from 'react';
import type { CanvasNode } from '../../../../types';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../../../config/materialLibrary';
import type { AssetAtMentionItem } from '../../../UI/PromptTextareaWithAssetAtMention';
import { collectMaterialAtMentionEntries, getMaterialAtMentionCategoryNames } from '../../../../utils/materialAtMention';
import { getGenImageVideoOutputUrlAndAssetId } from '../../../../utils/genNodeOutputUrl';
import { resolveInputImageUrlForDownstream } from '../../../../utils/globalOssMaterial';
import { isVideoUrl } from '../../../../utils/image';

type Options = {
  nodeId: string;
  nodes?: CanvasNode[];
  materialLibraryTree?: MaterialLibraryFolder | null;
  getMaterialLibraryPreviewUrl?: (asset: MaterialLibraryAsset) => Promise<string | null>;
};

/** Candidate queries only; reference insertion and document writes remain in commands. */
export function useEditImageMentionCandidates({ nodeId, nodes, materialLibraryTree, getMaterialLibraryPreviewUrl }: Options) {
  const editImageAssetAtMentionCategories = useMemo(
    () => getMaterialAtMentionCategoryNames(materialLibraryTree ?? null),
    [materialLibraryTree],
  );
  const editImageMaterialAtMentionBase = useMemo(
    () =>
      collectMaterialAtMentionEntries(materialLibraryTree ?? null, {
        kinds: ["image"],
      }),
    [materialLibraryTree],
  );
  const [
    editImageMaterialAtMentionThumbByPath,
    setEditImageMaterialAtMentionThumbByPath,
  ] = useState<Record<string, string>>({});
  useEffect(() => {
    if (
      !getMaterialLibraryPreviewUrl ||
      editImageMaterialAtMentionBase.length === 0
    ) {
      setEditImageMaterialAtMentionThumbByPath({});
      return;
    }
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      await Promise.all(
        editImageMaterialAtMentionBase.slice(0, 160).map(async (entry) => {
          try {
            const url = await getMaterialLibraryPreviewUrl(entry.materialAsset);
            if (url) next[entry.id] = url;
          } catch {
            /* ignore */
          }
        }),
      );
      if (!cancelled) setEditImageMaterialAtMentionThumbByPath(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [getMaterialLibraryPreviewUrl, editImageMaterialAtMentionBase]);
  const editImageAssetAtMentionItems = useMemo<AssetAtMentionItem[]>(
    () =>
      editImageMaterialAtMentionBase.map((entry) => ({
        id: entry.id,
        name: entry.name,
        category: entry.category,
        thumbnailUrl: editImageMaterialAtMentionThumbByPath[entry.id] || "",
        materialAsset: entry.materialAsset,
        canvasMediaKind: entry.canvasMediaKind,
      })),
    [editImageMaterialAtMentionBase, editImageMaterialAtMentionThumbByPath],
  );
  const editImageCanvasAtMentionItems = useMemo<AssetAtMentionItem[]>(() => {
    const items: AssetAtMentionItem[] = [];
    for (const n of nodes ?? []) {
      if (n.id === nodeId) continue;
      if (n.type === "input-image") {
        const url = resolveInputImageUrlForDownstream(n);
        if (!url) continue;
        items.push({
          id: `canvas-${n.id}`,
          name: n.nodeName || "画布图片",
          category: "从画布上选择",
          thumbnailUrl: url,
          fromCanvas: true,
          sourceCanvasNodeId: n.id,
          canvasSourceNodeType: "input-image",
          canvasMediaKind: "image",
        });
        continue;
      }
      if (n.type === "gen-image" || n.type === "gen-video") {
        const resolved = getGenImageVideoOutputUrlAndAssetId(n);
        if (!resolved?.url) continue;
        const asVideo = n.type === "gen-video" || isVideoUrl(resolved.url);
        if (asVideo) continue;
        items.push({
          id: `canvas-${n.id}`,
          name: n.nodeName || "画布 AI 绘画",
          category: "从画布上选择",
          thumbnailUrl: resolved.url,
          fromCanvas: true,
          sourceCanvasNodeId: n.id,
          canvasSourceNodeType:
            n.type === "gen-image" ? "gen-image" : "gen-video",
          canvasMediaKind: "image",
        });
      }
    }
    return items;
  }, [nodes, nodeId]);
  const editImageMergedAtMentionItems = useMemo<AssetAtMentionItem[]>(
    () => [...editImageCanvasAtMentionItems, ...editImageAssetAtMentionItems],
    [editImageCanvasAtMentionItems, editImageAssetAtMentionItems],
  );

  return { editImageAssetAtMentionCategories, editImageMergedAtMentionItems };
}
