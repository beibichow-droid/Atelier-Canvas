import React from 'react';
import { usePoseReferenceLibrary } from '../hooks/usePoseReferenceLibrary';
import { LazyPoseReferenceSidebar, MountWhen } from './lazyDeferredUi';
import { getEagleContentUrl, revealEagleFile } from '../services/eagleMedia';

export interface PoseReferenceHostProps {
    isOpen: boolean;
    isDark: boolean;
    initialDataSource?: 'local' | 'eagle';
    onClose: () => void;
    onInsertPose: (url: string, title: string, mediaType?: 'image' | 'video' | 'audio') => Promise<void>;
    toastSuccess: (message: string) => void;
    toastError: (message: string) => void;
}

/** 姿势库 hook 与侧栏：仅在打开时挂载，避免启动时扫盘/Eagle */
export function PoseReferenceHost({
    isOpen,
    isDark,
    initialDataSource,
    onClose,
    onInsertPose,
    toastSuccess,
    toastError,
}: PoseReferenceHostProps) {
    const poseLibrary = usePoseReferenceLibrary({ enabled: isOpen, initialDataSource });

    if (!isOpen) return null;

    return (
        <MountWhen show={isOpen}>
            <LazyPoseReferenceSidebar
                isOpen={true}
                isDark={isDark}
                items={poseLibrary.items}
                loading={poseLibrary.loading}
                error={poseLibrary.error}
                folderPath={poseLibrary.folderPath}
                folderPaths={poseLibrary.folderPaths}
                isTauri={poseLibrary.isTauri}
                favoritedIds={poseLibrary.favoritedIds}
                dataSource={poseLibrary.dataSource}
                eagleFolders={poseLibrary.eagleFolders}
                currentEagleFolderId={poseLibrary.currentEagleFolderId}
                eagleTotalCount={poseLibrary.eagleTotalCount}
                eagleLoadCount={poseLibrary.eagleLoadCount}
                onShowAllEagle={poseLibrary.showAllEagle}
                onClose={onClose}
                onChooseFolder={poseLibrary.chooseFolder}
                onSwitchFolder={poseLibrary.switchFolder}
                onRemoveCurrentFolder={poseLibrary.removeCurrentFolder}
                onClearFolder={poseLibrary.clearFolder}
                onSelectFiles={poseLibrary.isTauri ? undefined : poseLibrary.setItemsFromFiles}
                onConnectEagle={poseLibrary.isTauri ? poseLibrary.connectEagle : undefined}
                onSwitchEagleFolder={poseLibrary.switchEagleFolder}
                onSwitchToLocal={poseLibrary.switchToLocal}
                getPreviewUrl={poseLibrary.getPreviewUrl}
                getContentUrl={getEagleContentUrl}
                onRevealFile={revealEagleFile}
                onToggleFavorite={poseLibrary.toggleFavorite}
                onInsertPose={async (item) => {
                    try {
                        const url = await poseLibrary.getInsertUrl(item);
                        if (url) {
                            await onInsertPose(url, item.title, item.kind === 'video' || item.kind === 'audio' ? item.kind : undefined);
                            toastSuccess(`已将「${item.title}」插入到画布`);
                        } else {
                            toastError('无法读取该素材');
                        }
                    } catch (error) {
                        toastError((error as Error).message || '素材插入失败');
                    }
                }}
            />
        </MountWhen>
    );
}
