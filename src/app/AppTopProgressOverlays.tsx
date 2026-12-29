/** Global task progress and the independently subscribed project progress host. */
import React, { useSyncExternalStore } from 'react';
import { ArtisticProgress } from '../components/UI';
import type { ProjectIOProgressSource } from './projectLifecycle/projectIOProgress';
import type { ProjectSaveReceipt } from './projectLifecycle/projectSaveSession';
import type { ProjectProgressSource } from './projectPersistence/projectProgressStore';
import { ProjectProgressOverlayHost } from './projectPersistence/ProjectProgressOverlayHost';

export interface AppTopProgressOverlaysProps {
    isDark: boolean;
    ioProgressSource: ProjectIOProgressSource;
    projectSaving: boolean;
    projectLoading: boolean;
    projectReceipt: ProjectSaveReceipt | null;
    projectProgressStore: ProjectProgressSource;
}

export const AppTopProgressOverlays = React.memo(function AppTopProgressOverlays({
    isDark, ioProgressSource, projectSaving, projectLoading, projectReceipt, projectProgressStore,
}: AppTopProgressOverlaysProps) {
    return <>
        <ProjectIOProgressOverlay isDark={isDark} source={ioProgressSource} />
        <ProjectProgressOverlayHost isDark={isDark} projectSaving={projectSaving}
            projectLoading={projectLoading} receipt={projectReceipt} progressStore={projectProgressStore} />
    </>;
});

function ProjectIOProgressOverlay({ isDark, source }: { isDark: boolean; source: ProjectIOProgressSource }) {
    const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
    return <ArtisticProgress visible={state.visible} progress={state.progress}
        status={state.status} type={state.type} isDark={isDark} />;
}
