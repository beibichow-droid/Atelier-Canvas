import { FolderOpen, Home, LayoutGrid } from 'lucide-react';
import { goStudioCanvas, goStudioHome, goStudioProjects, type StudioView } from './studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const TABS: Array<{ id: StudioView; label: string; icon: typeof Home }> = [
    { id: 'home', label: '主页', icon: Home },
    { id: 'projects', label: '项目库', icon: FolderOpen },
    { id: 'canvas', label: '画布空间', icon: LayoutGrid },
];

export function StudioCenterNav({ view }: { view: StudioView }) {
    useUiLanguage();
    return (
        <div className="studio-center-nav">
            <div className="studio-center-nav__bar">
                {TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = view === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            className={`studio-center-nav__item${active ? ' is-active' : ''}`}
                            onClick={() => {
                                if (tab.id === 'home') goStudioHome();
                                else if (tab.id === 'projects') goStudioProjects();
                                else goStudioCanvas();
                            }}
                        >
                            {active ? <span className="studio-center-nav__glow" aria-hidden /> : null}
                            <Icon size={15} strokeWidth={1.75} />
                            <span>{tUi(tab.label)}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
