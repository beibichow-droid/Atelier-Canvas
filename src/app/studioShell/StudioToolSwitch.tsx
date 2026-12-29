import { LayoutGrid, Lightbulb, Wrench, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { closeInspirationBrowse, getInspirationSeen, getInspirationSeenServer, studioSwitchSlots, subscribeInspirationBrowse } from '../../features/inspiration/inspirationBrowseSession';
import { goStudioCanvas, goStudioInspiration, useStudioShellValue } from './studioShellStore';
import { useStudioContentTheme } from './studioContentTheme';
import { closeStudioToolboxTool, getStudioToolboxServerSurface, getStudioToolboxSurface, reopenStudioToolboxTool, subscribeStudioToolboxImage } from './studioToolboxSession';

/** 画布、最近的工具、以及点进之后的灵感。灵感不常驻，一行最多三个。 */
export function StudioToolSwitch({ variant, isDark }: { variant: 'canvas' | 'tools'; isDark?: boolean }) {
    useUiLanguage();
    const theme = useStudioContentTheme();
    const dark = isDark ?? theme.isDark;
    const view = useStudioShellValue('view');
    const snap = useSyncExternalStore(subscribeStudioToolboxImage, getStudioToolboxSurface, getStudioToolboxServerSurface);
    const inspirationSeen = useSyncExternalStore(subscribeInspirationBrowse, getInspirationSeen, getInspirationSeenServer);
    const tool = snap.activeTool;
    const slots = studioSwitchSlots(!!tool, inspirationSeen);
    if (variant === 'canvas' && slots.length < 2) return null;

    const openCanvas = () => goStudioCanvas();
    if (slots.length < 2) {
        return (
            <button type="button" className="studio-tool-back" onClick={openCanvas}>
                <LayoutGrid size={15} strokeWidth={1.75} />{tUi('回到画布')}
            </button>
        );
    }

    const onTool = !!tool && view === 'toolbox' && snap.screen === tool.id;
    const label = slots.length === 3 ? tUi('画布、工具与灵感') : inspirationSeen ? tUi('画布与灵感') : tUi('画布与工具');
    return (
        <div
            className={`studio-tool-switch${variant === 'canvas' || !dark ? ' is-canvas' : ''}${dark ? '' : ' is-light'}`}
            role="tablist"
            aria-label={label}
        >
            {slots.map(slot => slot === 'canvas' ? (
                <button key="canvas" type="button" role="tab" aria-selected={view === 'canvas'} title={tUi('回到画布')} onClick={openCanvas}>
                    <LayoutGrid size={14} strokeWidth={1.75} />{tUi('画布')}
                </button>
            ) : slot === 'tool' && tool ? (
                <div key="tool" className="studio-tool-tab" role="presentation">
                    <button type="button" role="tab" aria-selected={onTool} title={tUi(tool.label)} onClick={() => reopenStudioToolboxTool()}>
                        <Wrench size={14} strokeWidth={1.75} /><span>{tUi(tool.label)}</span>
                    </button>
                    <button type="button" className="studio-tool-close" aria-label={tUi('关闭 {0}', tUi(tool.label))} title={tUi('关闭 {0}', tUi(tool.label))} onClick={closeStudioToolboxTool}>
                        <X size={13} strokeWidth={1.75} />
                    </button>
                </div>
            ) : (
                <div key="inspiration" className="studio-tool-tab" role="presentation">
                    <button type="button" role="tab" aria-selected={view === 'inspiration'} title={tUi('灵感')} onClick={() => goStudioInspiration()}>
                        <Lightbulb size={14} strokeWidth={1.75} /><span>{tUi('灵感')}</span>
                    </button>
                    <button type="button" className="studio-tool-close" aria-label={tUi('关闭 {0}', tUi('灵感'))} title={tUi('关闭 {0}', tUi('灵感'))} onClick={closeInspirationBrowse}>
                        <X size={13} strokeWidth={1.75} />
                    </button>
                </div>
            ))}
        </div>
    );
}
