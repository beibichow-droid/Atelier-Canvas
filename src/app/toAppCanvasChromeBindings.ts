import type { Dispatch, ReactNode, Ref, RefObject, SetStateAction } from 'react';
import type { AppTopProgressOverlaysProps } from './AppTopProgressOverlays';
import type { CanvasSelectionGroupBindings } from './useCanvasSelectionGroupBindings';
import type { useCanvasNodeRuntimeAssembly } from './canvasNodes/useCanvasNodeRuntimeAssembly';
import type { CanvasConnectionRenderPlan } from './canvasConnection/useCanvasConnectionRenderPlan';
import type { CanvasStageEventHandlers, CanvasStageVisualState } from '../components/Canvas/CanvasStage';
import type { OssThumbZone } from '../utils/ossThumbViewport';
import type { toCanvasViewportHeaderVisual } from './sidebar/toCanvasViewportHeaderVisual';
import type { toHistoryPanelHostActions, toHistoryPanelHostChrome } from './history/toHistoryPanelHostBindings';
import type {
    toChatPanelHostCanvasBridge,
    toChatPanelHostChrome,
    toChatPanelHostSession,
} from './chat/toChatPanelHostBindings';
import type { toCanvasViewportToolChromeLayout, toCanvasViewportToolbarVisual } from './sidebar/toCanvasViewportToolbarVisual';
import type { toCanvasViewportDoodleChrome } from './sidebar/CanvasViewportToolChrome';
import type {
    toCanvasBatchConnectionDialsProps,
    toCanvasProjectBarProps,
    toCanvasReferencePickBannerProps,
    toCanvasStageGrid,
    toCanvasStageShell,
    toCanvasTextDraftOverlayProps,
} from './canvasStage/toCanvasStageViewport';
import type {
    toCanvasWorldConnectionChrome,
    toCanvasWorldConnectionCommands,
} from './canvasConnection/toCanvasWorldConnectionChrome';
import type {
    toCanvasGroupChromeCommands,
    toCanvasGroupChromeVisual,
    toGroupFrameAtmosphere,
} from './canvasNodes/toCanvasGroupChromeBindings';
import type {
    toCanvasSelectionOverlayCommands,
    toCanvasSelectionOverlayDocument,
} from './canvasNodes/toCanvasSelectionOverlayBindings';
import type { toCanvasDoodleLayerProps, toCanvasTextLayerProps } from './canvasAnnotation/toCanvasAnnotationLayerProps';
import type {
    toAppFloatingLightbox,
    toAppFloatingMinimap,
    toAppFloatingOverlaySession,
    toAppFloatingViewportChrome,
} from './overlays/toAppFloatingOverlayBindings';
import type { toAppModalStackAliases } from './overlays/toAppModalStackAliases';
import type {
    toAppModalCanvasMenus,
    toAppModalDocumentChrome,
    toAppModalLibraries,
    toAppModalSettings,
    toAppModalWorkspace,
} from './overlays/toAppModalStackBindings';
import type { CanvasNode, Character, KlingSubject } from '../types';
import type { PoseReferenceHostProps } from './PoseReferenceHost';
import type { ComponentProps } from 'react';
import type { MaterialLibraryPanelHost } from './materialLibrary/MaterialLibraryPanelHost';
import type { ProjectPanelHost } from './projectPanel/ProjectPanelHost';
import type { RhAppLibraryPanelHost } from './RhAppLibraryPanelHost';
import type { KlingSubjectsPanelHost } from './KlingSubjectsPanelHost';

type NodeRuntime = ReturnType<typeof useCanvasNodeRuntimeAssembly>;

export type AppCanvasShellVisual = {
    zoneMap: Map<string, OssThumbZone>;
    progress: AppTopProgressOverlaysProps;
    isDark: boolean;
    isPerfMode: boolean;
    isInteracting: boolean;
    zoomClassName: string;
    canvasBgColorDark: string;
    canvasBgColorLight: string;
    generationRunner: ReactNode;
    sharePreviewMode?: boolean;
};

export type AppCanvasHeaderParams = Parameters<typeof toCanvasViewportHeaderVisual>[0];

export type AppCanvasHistoryParams = Parameters<typeof toHistoryPanelHostChrome>[0] &
    Parameters<typeof toHistoryPanelHostActions>[0];

export type AppCanvasViewportHosts = {
    fadedIn: boolean;
    isDark: boolean;
    history: AppCanvasHistoryParams;
    characterLibrary: Character[];
    setCreateCharacterOpen: Dispatch<SetStateAction<boolean>>;
    setCharacterLibrary: Dispatch<SetStateAction<Character[]>>;
    poseLibraryOpen: boolean;
    setPoseLibraryOpen: Dispatch<SetStateAction<boolean>>;
    handleInsertPoseToCanvas: PoseReferenceHostProps['onInsertPose'];
    toastSuccess: PoseReferenceHostProps['toastSuccess'];
    toastError: PoseReferenceHostProps['toastError'];
    material: {
        open: boolean;
        library: ComponentProps<typeof MaterialLibraryPanelHost>['library'];
        setOpen: ComponentProps<typeof MaterialLibraryPanelHost>['setOpen'];
        setRolesOpen: ComponentProps<typeof MaterialLibraryPanelHost>['setRolesOpen'];
        refresh: ComponentProps<typeof MaterialLibraryPanelHost>['refresh'];
        insert: ComponentProps<typeof MaterialLibraryPanelHost>['insert'];
        insertMany: ComponentProps<typeof MaterialLibraryPanelHost>['insertMany'];
    };
    project: Omit<ComponentProps<typeof ProjectPanelHost>, 'isDark'>;
    rhAppLibrary: ComponentProps<typeof RhAppLibraryPanelHost>['rhAppLibrary'];
    setRhAppLibrary: Dispatch<SetStateAction<ComponentProps<typeof RhAppLibraryPanelHost>['rhAppLibrary']>>;
    fillRhNode: ComponentProps<typeof RhAppLibraryPanelHost>['onFillToNode'];
    klingSubjectLibrary: KlingSubject[];
    setCreateKlingSubjectOpen: Dispatch<SetStateAction<boolean>>;
    setKlingSubjectLibrary: Dispatch<SetStateAction<KlingSubject[]>>;
    sendKlingSubject: ComponentProps<typeof KlingSubjectsPanelHost>['onSendToNode'];
    toolChrome: {
        layout: Parameters<typeof toCanvasViewportToolChromeLayout>[0];
        toolbar: Parameters<typeof toCanvasViewportToolbarVisual>[0];
        doodle: Parameters<typeof toCanvasViewportDoodleChrome>[0];
    };
};

export type AppCanvasWorldStage = {
    shell: Parameters<typeof toCanvasStageShell>[0];
    visualState: CanvasStageVisualState;
    eventHandlers: CanvasStageEventHandlers;
    grid: Parameters<typeof toCanvasStageGrid>[0];
    emptyState: {
        nodeCount: number;
        emptyStateDismissed: boolean;
        projectBar: Parameters<typeof toCanvasProjectBarProps>[0];
    };
    referencePick: Parameters<typeof toCanvasReferencePickBannerProps>[0];
    textDraft: Parameters<typeof toCanvasTextDraftOverlayProps>[0];
    batchDials: Parameters<typeof toCanvasBatchConnectionDialsProps>[0];
    canvasContentRef: Ref<HTMLDivElement>;
    groupAtmosphere: Parameters<typeof toGroupFrameAtmosphere>[0];
    connections: {
        plan: CanvasConnectionRenderPlan;
        chrome: Parameters<typeof toCanvasWorldConnectionChrome>[0];
        commands: Parameters<typeof toCanvasWorldConnectionCommands>[0];
    };
    doodleLayer: Parameters<typeof toCanvasDoodleLayerProps>[0];
    selectionOverlay: Parameters<typeof toCanvasSelectionOverlayDocument>[0] &
        Parameters<typeof toCanvasSelectionOverlayCommands>[0] & {
            bindings: CanvasSelectionGroupBindings;
            onCollectionDragStart: (groupId: string, anchorX: number, anchorY: number) => void;
            onCollectionDragEnd: (groupId: string, anchorX?: number, anchorY?: number) => void;
            onDeleteStack: (groupId: string) => void;
            onRunSelected: (nodeIds: string[]) => void;
            onUpdateNode: (id: string, updates: Partial<CanvasNode>) => void;
        };
    textLayer: Parameters<typeof toCanvasTextLayerProps>[0];
    nodeLayer: {
        invalidation: NodeRuntime['canvasNodeLayerInvalidation'];
        viewport: NodeRuntime['canvasNodeLayerViewport'];
        session: NodeRuntime['canvasNodeLayerSession'];
        graphIndex: NodeRuntime['canvasNodeLayerGraphIndex'];
        promptLibrary: NodeRuntime['canvasNodeLayerPromptLibrary'];
        rendererRuntimeRef: NodeRuntime['canvasNodeRendererRuntimeRef'];
    };
    groupChrome: Parameters<typeof toCanvasGroupChromeVisual>[0] &
        Parameters<typeof toCanvasGroupChromeCommands>[0] & {
            bindings: CanvasSelectionGroupBindings;
        };
};

export type AppCanvasChatParams = {
    chrome: Parameters<typeof toChatPanelHostChrome>[0];
    session: Parameters<typeof toChatPanelHostSession>[0];
    canvasBridge: Parameters<typeof toChatPanelHostCanvasBridge>[0];
};

export type AppCanvasModalParams = {
    aliases: Parameters<typeof toAppModalStackAliases>[0];
    document: Parameters<typeof toAppModalDocumentChrome>[0];
    menus: Parameters<typeof toAppModalCanvasMenus>[0];
    settings: Parameters<typeof toAppModalSettings>[0];
    libraries: Parameters<typeof toAppModalLibraries>[0];
    workspace: Parameters<typeof toAppModalWorkspace>[0];
};

export type AppCanvasOverlayParams = {
    lightbox: Parameters<typeof toAppFloatingLightbox>[0];
    minimap: Parameters<typeof toAppFloatingMinimap>[0];
    viewport: Parameters<typeof toAppFloatingViewportChrome>[0];
    session: Parameters<typeof toAppFloatingOverlaySession>[0];
};

export type AppCanvasChromeProps = {
    shell: AppCanvasShellVisual;
    header: AppCanvasHeaderParams;
    hosts: AppCanvasViewportHosts;
    stage: AppCanvasWorldStage;
    chat: AppCanvasChatParams;
    modals: AppCanvasModalParams;
    overlays: AppCanvasOverlayParams;
};

/** Root shell only. Not the generate path, not world document writes. */
export function toAppCanvasShellVisual(params: AppCanvasShellVisual): AppCanvasShellVisual {
    return params;
}

export function toAppCanvasShellClassName(shell: Pick<
    AppCanvasShellVisual,
    'isDark' | 'isPerfMode' | 'isInteracting' | 'zoomClassName'
>): string {
    return `w-full max-w-full min-w-0 min-h-0 h-screen font-sans overflow-hidden select-none flex flex-col transition-colors duration-300 ${
        shell.isDark ? 'bg-[#09090b] text-white' : 'bg-zinc-100 text-zinc-900'
    } ${shell.isPerfMode ? 'perf-mode' : ''} ${shell.isInteracting ? 'interacting' : ''} ${shell.zoomClassName}`;
}

/** Identity bags so App stays the composition root without flattening generate() into chrome. */
export function toAppCanvasHeaderParams(params: AppCanvasHeaderParams): AppCanvasHeaderParams {
    return params;
}

export function toAppCanvasViewportHosts(params: AppCanvasViewportHosts): AppCanvasViewportHosts {
    return params;
}

export function toAppCanvasWorldStage(params: AppCanvasWorldStage): AppCanvasWorldStage {
    return params;
}

export function toAppCanvasChatParams(params: AppCanvasChatParams): AppCanvasChatParams {
    return params;
}

export function toAppCanvasModalParams(params: AppCanvasModalParams): AppCanvasModalParams {
    return params;
}

export function toAppCanvasOverlayParams(params: AppCanvasOverlayParams): AppCanvasOverlayParams {
    return params;
}
