import React from 'react';
import {
    Shield,
    Languages,
    Globe,
    Plug,
    Box,
    Grid3X3,
    FolderOpen,
    Image as ImageIcon,
    MessageSquare,
    Mic,
    Music,
    Video,
} from 'lucide-react';
import { SETTINGS_NAV_ITEMS, type SettingsNavId } from './settingsNav';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const NAV_ICONS: Record<SettingsNavId, React.ReactNode> = {
    Privacy: <Shield size={16} strokeWidth={1.75} />,
    Canvas: <Grid3X3 size={16} strokeWidth={1.75} />,
    ApiAccess: <Plug size={16} strokeWidth={1.75} />,
    Chat: <MessageSquare size={16} strokeWidth={1.75} />,
    Image: <ImageIcon size={16} strokeWidth={1.75} />,
    Video: <Video size={16} strokeWidth={1.75} />,
    '3D': <Box size={16} strokeWidth={1.75} />,
    Music: <Music size={16} strokeWidth={1.75} />,
    Speech: <Mic size={16} strokeWidth={1.75} />,
    Directories: <FolderOpen size={16} strokeWidth={1.75} />,
    Network: <Globe size={16} strokeWidth={1.75} />,
    Language: <Languages size={16} strokeWidth={1.75} />,
};

interface SettingsSidebarNavProps {
    activeId: SettingsNavId;
    onSelect: (id: SettingsNavId) => void;
    counts?: Partial<Record<SettingsNavId, number>>;
}

export const SettingsSidebarNav: React.FC<SettingsSidebarNavProps> = ({
    activeId,
    onSelect,
    counts,
}) => { useUiLanguage(); return ((
    <nav className="settings-workspace-nav" aria-label={tUi("设置分类")}>
        {SETTINGS_NAV_ITEMS.map((item) => {
            const count = counts?.[item.id];
            return (
                <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    className={`settings-workspace-nav-item${activeId === item.id ? ' is-active' : ''}`}
                    aria-current={activeId === item.id ? 'page' : undefined}
                >
                    <span className="settings-workspace-nav-icon">{NAV_ICONS[item.id]}</span>
                    <span className="settings-workspace-nav-label">{tUi(item.label)}</span>
                    {typeof count === 'number' ? (
                        <span className="settings-workspace-nav-count">{count}</span>
                    ) : null}
                </button>
            );
        })}
    </nav>
)); };
