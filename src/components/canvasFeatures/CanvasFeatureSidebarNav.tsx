import React, { useEffect, useState } from 'react';
import { Bell, Cat, ChevronRight, CircleUserRound, Cloud, Eraser, Grid3X3, KeyRound, Layers, MousePointer2, Share2, Sparkles, Square, Wand2 } from 'lucide-react';
import { getChatModelLogoUrl } from '../../utils/chatModelLogo';
import {
    type CanvasFeatureNavId,
    visibleCanvasFeatureNavItems,
    type CanvasFeatureAvailability,
} from './canvasFeatureNav';
import {
    CANVAS_TOOL_PAGE_TITLES,
    isCanvasToolNavId,
    visibleCanvasToolNavItems,
    type CanvasToolNavId,
} from './canvasFeatureTools';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type CanvasFeaturePageId = CanvasFeatureNavId | CanvasToolNavId;

const NAV_ICONS: Record<CanvasFeaturePageId, React.ReactNode> = {
    connection: <Share2 size={16} strokeWidth={1.75} />,
    canvas: <Grid3X3 size={16} strokeWidth={1.75} />,
    interaction: <MousePointer2 size={16} strokeWidth={1.75} />,
    node: <Square size={16} strokeWidth={1.75} />,
    channels: <Layers size={16} strokeWidth={1.75} />,
    sound: <Bell size={16} strokeWidth={1.75} />,
    platform: <KeyRound size={16} strokeWidth={1.75} />,
    media: <Cloud size={16} strokeWidth={1.75} />,
    pet: <Cat size={16} strokeWidth={1.75} />,
    jimeng: <Sparkles size={16} strokeWidth={1.75} />,
    codex: <CircleUserRound size={16} strokeWidth={1.75} />,
    openai: <span className="model-brand-logo" aria-hidden style={{ width: 16, height: 16, backgroundColor: 'currentColor', ['--model-brand-logo' as string]: `url("${getChatModelLogoUrl('openai', false)}")` }} />,
    google: <span className="model-brand-logo" aria-hidden style={{ width: 16, height: 16, backgroundColor: 'currentColor', ['--model-brand-logo' as string]: `url("${getChatModelLogoUrl('gemini', false)}")` }} />,
    superRes: <Wand2 size={16} strokeWidth={1.75} />,
    cache: <Eraser size={16} strokeWidth={1.75} />,
};

interface CanvasFeatureSidebarNavProps {
    activeId: CanvasFeaturePageId;
    onSelect: (id: CanvasFeaturePageId) => void;
    availability: CanvasFeatureAvailability;
    counts?: Partial<Record<CanvasFeatureNavId, number>>;
}

export const CanvasFeatureSidebarNav: React.FC<CanvasFeatureSidebarNavProps> = ({
    activeId,
    onSelect,
    availability,
}) => {
    useUiLanguage();
    const isToolActive = isCanvasToolNavId(activeId);
    const [toolsExpanded, setToolsExpanded] = useState(isToolActive);
    useEffect(() => {
        if (isToolActive) setToolsExpanded(true);
    }, [isToolActive]);

    const featureItems = visibleCanvasFeatureNavItems(availability);
    const toolItems = visibleCanvasToolNavItems();
    const renderItem = (item: { id: CanvasFeaturePageId; label: string }) => (
        <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`settings-workspace-nav-item${activeId === item.id ? ' is-active' : ''}`}
            title={item.id in CANVAS_TOOL_PAGE_TITLES ? CANVAS_TOOL_PAGE_TITLES[item.id as CanvasToolNavId] : item.label}
        >
            <span className="settings-workspace-nav-icon">{NAV_ICONS[item.id]}</span>
            <span className="settings-workspace-nav-label">{tUi(item.label)}</span>
        </button>
    );

    return (
        <nav className="settings-workspace-nav" aria-label={tUi("功能分类")}>
            {featureItems.map(renderItem)}
            {toolItems.length > 0 && (
                <>
                    <div className="settings-workspace-nav-divider" aria-hidden />
                    <button
                        type="button"
                        aria-expanded={toolsExpanded}
                        onClick={() => setToolsExpanded((open) => !open)}
                        className="settings-workspace-nav-group-toggle"
                    >
                        <span>{tUi("扩展与工具")}</span>
                        <ChevronRight
                            size={14}
                            strokeWidth={1.75}
                            className={`settings-workspace-nav-chevron${toolsExpanded ? ' is-open' : ''}`}
                            aria-hidden
                        />
                    </button>
                    {toolsExpanded && toolItems.map(renderItem)}
                </>
            )}
        </nav>
    );
};
