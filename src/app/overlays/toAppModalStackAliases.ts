import type { RefObject } from 'react';
import type { UseProjectIOParams } from '../../hooks/useProjectIO';

export type AppModalStackAliases = {
    canvasPortalEl: HTMLElement | null;
    setChatFiles: (next: File[] | ((prev: File[]) => File[])) => void;
    projectImportDocument: UseProjectIOParams['importDocument'];
};

/**
 * App → modal stack name mapping only.
 * Preview menus use the live canvas-content portal; Chat composer uses setChatComposerFiles.
 */
export function toAppModalStackAliases(params: {
    canvasContentRef: RefObject<HTMLDivElement | null>;
    setChatComposerFiles: (next: File[] | ((prev: File[]) => File[])) => void;
    projectImportDocument: UseProjectIOParams['importDocument'];
}): AppModalStackAliases {
    return {
        canvasPortalEl: params.canvasContentRef.current,
        setChatFiles: params.setChatComposerFiles,
        projectImportDocument: params.projectImportDocument,
    };
}
