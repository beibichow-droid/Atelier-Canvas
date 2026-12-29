import { createContext, type Dispatch, type SetStateAction } from 'react';
import type { ProjectOssProgress } from '../../hooks/useProjectOssBackup';
import type { CloudProjectMeta, ProjectListTab } from '../../utils/projectOssBackup';

export type StudioProjectUpload = {
    upload: (id: string) => Promise<void>;
    busy: boolean;
    available: boolean;
};

export type StudioProjectCloud = {
    listTab: ProjectListTab;
    setListTab: (tab: ProjectListTab) => void;
    cloudProjects: CloudProjectMeta[];
    cloudListFetched: boolean;
    ossBusy: boolean;
    ossMessage: string;
    ossProgress: ProjectOssProgress;
    ossAvailable: boolean;
    enabled: boolean;
    updateSettings: (patch: { enabled?: boolean }) => void;
    refreshCloudList: () => Promise<unknown>;
    isBackedUpOnOss: (projectId: string) => boolean;
    download: (id: string) => Promise<void>;
    deleteCloud: (id: string) => Promise<boolean | void>;
};

/** The shell consumes upload/cloud status without owning canvas persistence. */
export const StudioProjectPanelContext = createContext<{
    onProjectsChanged: () => void;
    upload: StudioProjectUpload | null;
    setUpload: Dispatch<SetStateAction<StudioProjectUpload | null>>;
    cloud: StudioProjectCloud | null;
    setCloud: Dispatch<SetStateAction<StudioProjectCloud | null>>;
} | null>(null);
