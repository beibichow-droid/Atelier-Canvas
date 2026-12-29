import { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Download, FileArchive, FolderOpen, FolderPlus, Package, X } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import {
    exportHarnessSkillRun,
    forgetHarnessSkillPackage,
    getHarnessSkillRun,
    importHarnessSkillPackage,
    listHarnessSkillPackages,
    startHarnessSkillRun,
    useHarnessSkillPackagesRevision,
} from '../../utils/harnessSkillPackages';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './conversationPickers.css';

/**
 * 技能包选择：导入 ZIP / 文件夹 / 路径，或从历史里选。选中后发送消息时
 * 在工作区 productions/ 下建制作文件夹，Agent 按技能包指示在里面工作。
 */
export function HarnessSkillPackagePicker({ value, scope, rootPath, onChange, disabled, isDark }: {
    value: string | undefined;
    /** 会话范围（conversationScopeKey）；制作文件夹按会话记录。 */
    scope: string | undefined;
    rootPath: string | null | undefined;
    onChange: (packageId: string | null) => void;
    disabled?: boolean;
    isDark: boolean;
}) {
    useUiLanguage();
    const revision = useHarnessSkillPackagesRevision();
    const anchor = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [path, setPath] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const native = isTauriEnvironment();
    // revision 变化时重读 localStorage 里的列表和制作文件夹。
    const packages = useMemo(() => listHarnessSkillPackages(), [revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const active = packages.find(item => item.id === value);
    const run = useMemo(() => getHarnessSkillRun(scope), [scope, revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const activeRun = run && active && run.packageId === active.id ? run : undefined;

    const work = async (task: () => Promise<string | void>) => {
        setPending(true);
        setError('');
        try {
            const message = await task();
            if (message) toastSuccess(message);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : tUi('技能包操作失败'));
        } finally {
            setPending(false);
        }
    };
    const importTask = async (source: string) => {
        const added = await importHarnessSkillPackage(source);
        onChange(added[0].id);
        setPath('');
    };
    const importFrom = (source: string) => work(() => importTask(source));
    const pick = (zip: boolean) => work(async () => {
        const { open: openDialog } = await import('@tauri-apps/plugin-dialog');
        const selected = await openDialog({ directory: !zip, multiple: false, title: tUi(zip ? '导入技能包 ZIP' : '选择技能包文件夹'), ...(zip ? { filters: [{ name: 'ZIP', extensions: ['zip'] }] } : {}) });
        if (!selected || Array.isArray(selected)) return;
        return importTask(selected);
    });
    const busy = disabled || pending;

    return (
        <div className="relative" data-harness-skill-package-picker>
            <button ref={anchor} type="button" className={`harness-composer-action ${active ? 'is-selected' : ''}`}
                disabled={disabled} aria-expanded={open}
                aria-label={active ? tUi('技能包：{0}', active.name) : tUi('选择技能包')}
                title={active ? tUi('技能包：{0}{1}', active.name, activeRun ? ` · ${activeRun.runDir}` : '') : tUi('选择技能包：按技能包指示在新的制作文件夹里完成任务')}
                onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(value => !value); }}
                onMouseDown={event => event.stopPropagation()}>
                <Package size={14} />
                {active ? <span className="truncate max-w-[72px]">{active.name}</span> : null}
                <ChevronDown size={12} />
            </button>
            <FloatingPortalMenu open={open} anchorRef={anchor} isDark={isDark} placement="auto" align="left" gap={6} unstyled zIndex={10350}
                dataPortalAttr="data-harness-skill-package-menu" className={`harness-picker harness-package-picker ${isDark ? 'is-dark' : ''}`}>
                <div className="harness-picker-head">
                    <span>{tUi('技能包')}</span>
                    <button type="button" className="harness-picker-icon" aria-label={tUi('关闭')} onClick={() => setOpen(false)}><X size={14} /></button>
                </div>
                {!native ? <p className="harness-picker-hint">{tUi('技能包需要在桌面应用里使用。')}</p> : null}
                {error ? <p className="harness-package-error" role="alert">{error}</p> : null}
                {active ? (
                    <section className="harness-package-current" aria-label={tUi('当前技能包')}>
                        <strong title={[active.sourcePath, activeRun?.runDir].filter(Boolean).join('\n')}>{active.name}{active.version ? ` ${active.version}` : ''}</strong>
                        <div className="harness-package-actions">
                            <button type="button" disabled={busy || !scope || !rootPath} onClick={() => void work(async () => {
                                const next = await startHarnessSkillRun(scope!, rootPath!, active.id);
                                return tUi('已新建 {0}', next.runDir);
                            })}><FolderPlus size={13} />{tUi('新建制作文件夹')}</button>
                            <button type="button" disabled={busy || !activeRun} onClick={() => void work(async () => {
                                const target = await exportHarnessSkillRun(activeRun!);
                                return target ? tUi('已保存到 {0}', target) : undefined;
                            })}><Download size={13} />{tUi('打包下载')}</button>
                            <button type="button" disabled={busy} onClick={() => onChange(null)}>{tUi('不使用')}</button>
                        </div>
                    </section>
                ) : null}
                <div className="harness-package-actions">
                    <button type="button" disabled={busy || !native} onClick={() => void pick(true)}><FileArchive size={13} />{tUi('导入 ZIP')}</button>
                    <button type="button" disabled={busy || !native} onClick={() => void pick(false)}><FolderOpen size={13} />{tUi('选择文件夹')}</button>
                </div>
                <form className="harness-picker-search" onSubmit={event => { event.preventDefault(); if (path.trim()) void importFrom(path); }}>
                    <input value={path} disabled={busy || !native} onChange={event => setPath(event.target.value)}
                        aria-label={tUi('技能包路径')} placeholder={tUi('粘贴技能包文件夹或 ZIP 路径，回车导入')} />
                </form>
                <div className="harness-picker-caption harness-package-caption">{tUi('历史技能包')}</div>
                {packages.length ? (
                    <div className="harness-picker-list">
                        {packages.map(item => (
                            <div key={item.id} className="harness-package-row">
                                <button type="button" className="harness-picker-option" aria-pressed={item.id === value} disabled={busy}
                                    title={item.description || item.sourcePath} onClick={() => { onChange(item.id); setOpen(false); }}>
                                    {item.id === value ? <Check size={12} /> : <Package size={12} />}
                                    <span>{item.name}{item.version ? ` ${item.version}` : ''}</span>
                                    <small>{tUi(item.origin === 'zip' ? 'ZIP' : '文件夹')}</small>
                                </button>
                                <button type="button" className="harness-picker-icon" disabled={busy} aria-label={tUi('从列表移除 {0}', item.name)}
                                    title={tUi('从列表移除，不删除文件')} onClick={() => {
                                        if (item.id === value) onChange(null);
                                        forgetHarnessSkillPackage(item.id);
                                    }}><X size={12} /></button>
                            </div>
                        ))}
                    </div>
                ) : <p className="harness-picker-empty">{tUi('还没有导入技能包')}</p>}
            </FloatingPortalMenu>
        </div>
    );
}
