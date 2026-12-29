import { LayoutGrid, List, Presentation } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export type WorkspaceMode = 'list' | 'grid' | 'canvas';

const MODES: Array<{ id: WorkspaceMode; label: string; icon: typeof List }> = [
    { id: 'list', label: '列表', icon: List },
    { id: 'grid', label: '宫格', icon: LayoutGrid },
    { id: 'canvas', label: '画布', icon: Presentation },
];

const KEY = 'qiaodoumayi_project_workspace_mode';

export function readWorkspaceMode(): WorkspaceMode {
    try {
        const value = localStorage.getItem(KEY);
        return value === 'grid' || value === 'canvas' ? value : 'list';
    } catch { return 'list'; }
}

export function saveWorkspaceMode(mode: WorkspaceMode): void {
    try { localStorage.setItem(KEY, mode); } catch { /* 隐私模式下不记忆 */ }
}

/** 列表 / 宫格 / 画布 三种查看方式，同一批文件换一种排法。 */
export function WorkspaceModeSwitch({ value, onChange }: { value: WorkspaceMode; onChange: (mode: WorkspaceMode) => void }) {
    useUiLanguage();
    return (
        <div className="pw-mode-switch" role="radiogroup" aria-label={tUi('查看方式')}>
            {MODES.map(mode => (
                <button key={mode.id} type="button" role="radio" aria-checked={value === mode.id} className={value === mode.id ? 'is-active' : undefined}
                    onClick={() => onChange(mode.id)}>
                    <mode.icon size={14} aria-hidden />
                    <span>{tUi(mode.label)}</span>
                </button>
            ))}
        </div>
    );
}
