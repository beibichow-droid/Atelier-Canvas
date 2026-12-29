import { useMemo, type Dispatch, type SetStateAction } from 'react';
import { closeProductionCenter, getProductionCenterState, openProductionCenter } from '../../stores/productionCenterStore';
import { closeProjectMemoryPanel, getProjectMemoryPanelState, openProjectMemoryPanel } from '../../stores/projectMemoryPanelStore';
import { toggleHistoryPanel } from '../../utils/historyPanelOpenStore';
import { libraryPanelStore } from '../../stores/libraryPanelStore';
import { createSidebarController, type SidebarPanelPort, type SidebarTool } from './sidebarController';

type SetOpen = Dispatch<SetStateAction<boolean>>;
type Bindings = {
    setHistoryOpen: SetOpen;
    setCharactersOpen: SetOpen;
    setKlingSubjectsOpen: SetOpen;
    setRhAppLibraryOpen: SetOpen;
    setProjectPanelOpen: SetOpen;
    setMaterialLibraryOpen: SetOpen;
    setPoseLibraryOpen: SetOpen;
    setActiveTool: (tool: SidebarTool) => void;
};

const localPanel = (setOpen: SetOpen): SidebarPanelPort => ({
    close: () => setOpen(false),
    toggle: () => setOpen(previous => !previous),
});

/** Stable command map; no subscriptions to panel contents or rendered open snapshots. */
export function useSidebarController({
    setHistoryOpen, setCharactersOpen, setKlingSubjectsOpen, setRhAppLibraryOpen,
    setProjectPanelOpen, setMaterialLibraryOpen, setPoseLibraryOpen, setActiveTool,
}: Bindings) {
    return useMemo(() => createSidebarController({
        history: { close: () => setHistoryOpen(false), toggle: toggleHistoryPanel },
        characters: localPanel(setCharactersOpen),
        'kling-subjects': localPanel(setKlingSubjectsOpen),
        'rh-app-library': localPanel(setRhAppLibraryOpen),
        project: localPanel(setProjectPanelOpen),
        material: localPanel(setMaterialLibraryOpen),
        pose: localPanel(setPoseLibraryOpen),
        'production-center': {
            close: closeProductionCenter,
            toggle: () => getProductionCenterState().open ? closeProductionCenter() : openProductionCenter('current'),
        },
        'project-memory': {
            close: closeProjectMemoryPanel,
            toggle: () => getProjectMemoryPanelState().open ? closeProjectMemoryPanel() : openProjectMemoryPanel('personal'),
        },
    }, setActiveTool, libraryPanelStore.batch), [
        setHistoryOpen, setCharactersOpen, setKlingSubjectsOpen, setRhAppLibraryOpen,
        setProjectPanelOpen, setMaterialLibraryOpen, setPoseLibraryOpen, setActiveTool,
    ]);
}
