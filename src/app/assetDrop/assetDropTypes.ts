import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem, ViewState } from '../../types';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import type { InputImageCanvasDropResult } from '../../utils/inputImageCanvasDrop';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export type Point = { x: number; y: number };
export type AssetDropPayload =
    | { type: 'history-item'; item: HistoryItem }
    | { type: 'material-library-asset'; assetPath: string; parentPath: string }
    | { type: 'pose-reference'; itemId: string; title: string; filePath?: string; imageUrl?: string; mediaType?: 'image' | 'video' | 'audio' }
    | { type: 'local-skill-image'; rootPath: string; relPath: string };
export type PreparedPose = { url: string; settingsExtras: Record<string, unknown>; contentAssetId?: string };
export type PreparedMaterial = { content: string; settingsExtras?: Record<string, unknown> };
export interface AssetDropServices {
    history(item: HistoryItem, nodes: CanvasNode[], createObjectURL?: (blob: Blob) => string): Promise<InputImageCanvasDropResult | null>;
    material(asset: MaterialLibraryAsset): Promise<PreparedMaterial | null>;
    dimensions(content: string, remote: string, signal: AbortSignal): Promise<{ w: number; h: number } | null>;
    poseUrl(payload: Extract<AssetDropPayload, { type: 'pose-reference' }>): Promise<string | null>;
    localSkill(rootPath: string, relPath: string): Promise<InputImageCanvasDropResult | null>;
    loading(): string;
    removeLoading(id: string): void;
    error(message: string): void;
    success(message: string): void;
    report(error: unknown): void;
}
export interface AssetDropBindings {
    document: GenerationDocumentSession;
    canvasRef: RefObject<HTMLDivElement>;
    viewRef: MutableRefObject<ViewState>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    materialFolders: MaterialLibraryFolder[];
    resolvePose(imageUrl: string, title?: string, mediaType?: 'image' | 'video' | 'audio'): Promise<PreparedPose>;
    reconcileViewport(): void;
    endInteraction(): void;
    generateId(): string;
    suspended: boolean;
}
export interface AssetInsertion {
    build(id: string, nodes: CanvasNode[]): CanvasNode;
    selection: 'single' | 'replace' | 'unchanged';
}
