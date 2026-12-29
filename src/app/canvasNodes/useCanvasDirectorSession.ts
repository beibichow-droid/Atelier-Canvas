import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { DIRECTOR3D_SCENE_SETTING_KEY, parseDirector3DPersistedState } from '../../features/director3d/director3dPersistence';
import { canvasViewCenteredOnWorld } from '../../utils/canvasRenderScale';
import { useCanvasStageSession } from './useCanvasStageSession';

type Options = {
    document: GenerationDocumentSession; nodes: CanvasNode[]; nodesRef: MutableRefObject<CanvasNode[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    nodeIdRef: MutableRefObject<string | null>; justClosedRef: MutableRefObject<boolean>;
    cancelFocus: () => void;
    viewportSize: Parameters<typeof canvasViewCenteredOnWorld>[3];
    commitView: (view: ReturnType<typeof canvasViewCenteredOnWorld>) => void;
};
/** 3D 工作台会话和场景缓存；截图命令继续由已有媒体命令管理。 */
export function useCanvasDirectorSession(options: Options) {
    const session = useCanvasStageSession({
        ...options, nodeType: 'director-3d', settingKey: DIRECTOR3D_SCENE_SETTING_KEY,
        openEvent: 'qiaodoumayi-open-director-3d', parse: parseDirector3DPersistedState,
    });
    const director3DSmartBuild = Boolean(options.nodes.find(n => n.id === session.nodeId)?.settings?.smartBuild) && !session.initialDocument;
    return {
        director3DOpen: session.open, setDirector3DOpen: session.setOpen, director3DInitialScene: session.initialDocument, director3DSmartBuild,
        handleDirector3DSceneChange: session.handleDocumentChange, openDirector3DForNode: session.openForNode,
        openDirector3DDetached: session.openDetached, closeDirector3D: session.close,
    };
}
