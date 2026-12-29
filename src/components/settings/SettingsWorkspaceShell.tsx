import React from 'react';
import { SettingsSidebarNav } from './SettingsSidebarNav';
import { SETTINGS_PAGE_TITLES, type SettingsNavId } from './settingsNav';
import { WorkspaceLoadingBody, WorkspaceShell } from '../workspace/WorkspaceShell';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface SettingsWorkspaceShellProps {
    isDark: boolean;
    onClose: () => void;
    activeId: SettingsNavId;
    onSelect: (id: SettingsNavId) => void;
    counts?: Partial<Record<SettingsNavId, number>>;
    children: React.ReactNode;
    hidden?: boolean;
}

export const SettingsWorkspaceShell: React.FC<SettingsWorkspaceShellProps> = ({
    isDark,
    onClose,
    activeId,
    onSelect,
    counts,
    children,
    hidden = false,
}) => {
    useUiLanguage();
    return (
        <WorkspaceShell
            isDark={isDark}
            onClose={onClose}
            brand={tUi("全局设置")}
            title={tUi(SETTINGS_PAGE_TITLES[activeId])}
            hidden={hidden}
            sidebar={<SettingsSidebarNav activeId={activeId} onSelect={onSelect} counts={counts} />}
        >
            {children}
        </WorkspaceShell>
    );
};

export const SettingsWorkspaceLoadingShell: React.FC<{
    isDark: boolean;
    onClose: () => void;
}> = ({ isDark, onClose }) => { useUiLanguage(); return ((
    <SettingsWorkspaceShell isDark={isDark} onClose={onClose} activeId="Chat" onSelect={() => {}}>
        <WorkspaceLoadingBody isDark={isDark} />
    </SettingsWorkspaceShell>
)); };
