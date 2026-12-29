import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../../../types';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import type { persistReplacedInputImageToLocalCache } from '../../../../utils/inputImageReplaceLocalCache';
import type { uploadGlobalMaterialFile, buildUrlOnlyNodePatch } from '../../../../utils/globalOssMaterial';
import type { FileImportIO } from './fileImportIO';
import type { MaterialDropResolver, TransferImportIO } from './transferImportIO';
import type { NativeFileIO } from './nativeFileImport';

export type MediaIO = {
    localMode: () => boolean;
    ossEnabled: () => boolean;
    persist: typeof persistReplacedInputImageToLocalCache;
    upload: typeof uploadGlobalMaterialFile;
    ossPatch: typeof buildUrlOnlyNodePatch;
    invalidate: (ref: string) => void;
    warn: (message: string, error: unknown) => void;
};
export type InputMediaPorts = {
    node: CanvasNode;
    connections?: Connection[];
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    document?: GenerationDocumentSession;
    onLocalPreview: (url: string) => void;
    onIntrinsic: (size: { width: number; height: number }) => void;
    io: MediaIO;
    fileIO?: FileImportIO;
    resolveMaterialLibraryDrop?: MaterialDropResolver;
    transferIO?: TransferImportIO;
    nativeIO?: NativeFileIO;
};
