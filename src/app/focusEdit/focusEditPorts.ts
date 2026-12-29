import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { recognizeFocusEditDetailAtPoint } from '../../services/focusEditRecognition';
import { cropFocusEditThumbnail } from '../../utils/focusEditPrompt';
import { resolveFocusEditImage } from './resolveFocusEditImage';

export const defaultFocusEditIO = { resolveImage: resolveFocusEditImage, recognize: recognizeFocusEditDetailAtPoint, crop: cropFocusEditThumbnail };
export type FocusEditIO = typeof defaultFocusEditIO;
type RecognizeArgs = Parameters<FocusEditIO['recognize']>[0];
export type FocusEditPorts = {
    document: GenerationDocumentSession;
    nodes: CanvasNode[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    apiConfigs: RecognizeArgs['apiConfigs'];
    globalApiKey: string;
    modelId: string;
    platformGroup: string;
    active: boolean;
    cancelPicking: () => void;
    notify: (message: string, kind: 'success' | 'error') => void;
    openPrompt: (targetId: string, mode: 'explicit' | 'selection' | 'refresh') => void;
    generateId: () => string;
    io: FocusEditIO;
};
