import { useContext, useEffect, useRef, type ComponentProps } from 'react';
import { StudioProjectPanelContext } from '../studioShell/StudioProjectPanelContext';
import type { useProjectOssBackup } from '../../hooks/useProjectOssBackup';
import { LazyProjectPanel, MountWhen } from '../lazyDeferredUi';
import type { ProjectPanelActions } from './projectPanelActions';
import type { ProjectProgressSource } from '../projectPersistence/projectProgressStore';
import { useProjectProgress } from '../projectPersistence/useProjectProgress';

type LocalState = Pick<ComponentProps<typeof LazyProjectPanel>,
    'isDark' | 'projects' | 'currentProjectId' | 'currentProjectName' |
    'isSaving' | 'isLoading' | 'progress' | 'projectName'>;
type CloudState = Pick<ReturnType<typeof useProjectOssBackup>,
    'settings' | 'updateSettings' | 'listTab' | 'setListTab' | 'cloudProjects' | 'cloudListFetched' |
    'ossBusy' | 'ossMessage' | 'ossProgress' | 'ossAvailable' | 'refreshCloudList' | 'isBackedUpOnOss'> & { uploadAvailable?: boolean };

/** Small view adapter, not a new document/state owner. Close still uses the synchronous layout port. */
type Props = LocalState & {
    open: boolean;
    actions: ProjectPanelActions;
    cloud: CloudState;
    progressStore?: ProjectProgressSource;
};

export function ProjectPanelHost(props: Props) {
    const shell = useContext(StudioProjectPanelContext);
    useEffect(() => { shell?.onProjectsChanged(); }, [props.projects, shell?.onProjectsChanged]);
    const setUpload = shell?.setUpload;
    const setCloud = shell?.setCloud;
    const { actions, cloud } = props;
    const cloudRef = useRef(cloud);
    const actionsRef = useRef(actions);
    cloudRef.current = cloud;
    actionsRef.current = actions;
    const cloudProjectsKey = cloud.cloudProjects.map((project) => `${project.id}:${project.updatedAt}:${Number(project.hasLocal)}`).join(',');
    useEffect(() => {
        setUpload?.({
            upload: (id) => actionsRef.current.upload(id),
            busy: cloud.ossBusy,
            available: cloud.uploadAvailable ?? cloud.ossAvailable,
        });
    }, [setUpload, cloud.ossBusy, cloud.ossAvailable, cloud.uploadAvailable]);
    useEffect(() => () => setUpload?.(null), [setUpload]);
    useEffect(() => {
        const current = cloudRef.current;
        setCloud?.({
            listTab: current.listTab,
            setListTab: (tab) => cloudRef.current.setListTab(tab),
            cloudProjects: current.cloudProjects,
            cloudListFetched: current.cloudListFetched,
            ossBusy: current.ossBusy,
            ossMessage: current.ossMessage,
            ossProgress: current.ossProgress,
            ossAvailable: current.ossAvailable,
            enabled: current.settings.enabled,
            updateSettings: (patch) => cloudRef.current.updateSettings(patch),
            refreshCloudList: () => cloudRef.current.refreshCloudList(),
            isBackedUpOnOss: (id) => cloudRef.current.isBackedUpOnOss(id),
            download: (id) => actionsRef.current.download(id),
            deleteCloud: (id) => actionsRef.current.deleteCloud(id),
        });
    }, [
        setCloud, cloud.listTab, cloud.cloudListFetched, cloud.ossBusy, cloud.ossMessage,
        cloud.ossProgress.percent, cloud.ossProgress.message, cloud.ossProgress.kind, cloud.ossProgress.projectId,
        cloud.ossAvailable, cloud.settings.enabled, cloudProjectsKey,
    ]);
    useEffect(() => () => setCloud?.(null), [setCloud]);
    if (shell) return null;
    return <MountWhen show={props.open}><ProjectPanelContent {...props} /></MountWhen>;
}

function ProjectPanelContent({ open: _open, actions, cloud, progressStore, ...local }: Props) {
    const progress = useProjectProgress(progressStore, local.progress);
    return (
        <LazyProjectPanel {...local} progress={progress} isOpen={true}
            onClose={actions.close} onRefreshList={actions.refresh}
            onSaveCurrent={actions.saveCurrent} onSaveAs={actions.saveAs}
            onOpen={actions.open} onInsert={actions.insert} onDelete={actions.deleteLocal}
            ossSettings={cloud.settings} onOssSettingsChange={cloud.updateSettings}
            listTab={cloud.listTab} onListTabChange={cloud.setListTab}
            cloudProjects={cloud.cloudProjects} cloudListFetched={cloud.cloudListFetched}
            ossBusy={cloud.ossBusy} ossMessage={cloud.ossMessage}
            ossProgress={cloud.ossProgress} ossAvailable={cloud.ossAvailable}
            onRefreshCloudList={cloud.refreshCloudList} isBackedUpOnOss={cloud.isBackedUpOnOss}
            onUploadToCloud={actions.upload} onDownloadFromCloud={actions.download}
            onOpenFromCloud={actions.openCloud} onDeleteFromCloud={actions.deleteCloud}
        />
    );
}
