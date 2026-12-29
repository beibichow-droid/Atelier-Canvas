import { Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { open } from '@tauri-apps/plugin-dialog';
import { mkdir, readFile } from '@tauri-apps/plugin-fs';
import { importHarnessSkills, listSharedHarnessSkills, readHarnessSkillFolder, readHarnessSkillZip, sharedHarnessSkillRoot } from '../../utils/harnessSkillImport';
import {
    archiveWorkspaceSkill,
    createWorkspaceSkill,
    listCanvasLibrarySkills,
    listWorkspaceSkillRecords,
    setWorkspaceSkillEnabled,
    type WorkspaceSkillRecord,
    type WorkspaceSkillSource,
} from '../../utils/localSkillInstructions';

const SOURCE_LABEL: Record<WorkspaceSkillSource, string> = {
    '.agents/skills': '当前工作区',
    '.dsh/skills': 'DSH',
    '.claude/skills': 'Claude',
    skills: 'skills',
};

export function StudioHarnessSkills({ rootPath, busy }: { rootPath?: string; busy?: boolean }) {
    useUiLanguage();
    const [query, setQuery] = useState('');
    const [records, setRecords] = useState<WorkspaceSkillRecord[]>([]);
    const [shared, setShared] = useState<WorkspaceSkillRecord[]>([]);
    const [destination, setDestination] = useState<'workspace' | 'shared'>(rootPath ? 'workspace' : 'shared');
    const [notice, setNotice] = useState('');
    const [canvas, setCanvas] = useState<Array<{ path: string; name: string; description: string }>>([]);
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const load = useCallback(async () => {
        const [workspace, library, sharedSkills] = await Promise.all([
            rootPath ? listWorkspaceSkillRecords(rootPath).catch(() => []) : Promise.resolve([]),
            listCanvasLibrarySkills().catch(() => []),
            listSharedHarnessSkills().catch(() => []),
        ]);
        return { workspace, library, sharedSkills };
    }, [rootPath]);
    useEffect(() => {
        let cancelled = false;
        void load().then((next) => {
            if (cancelled) return;
            setRecords(next.workspace);
            setCanvas(next.library);
            setShared(next.sharedSkills);
        });
        return () => { cancelled = true; };
    }, [load]);
    const search = query.trim().toLowerCase();
    const matches = (label: string, detail: string, path: string) => `${label} ${detail} ${path}`.toLowerCase().includes(search);
    const visible = records.filter(skill => matches(skill.name, skill.description, skill.path));
    const library = canvas.filter(skill => matches(skill.name, skill.description, skill.path));
    const groups: Array<[string, WorkspaceSkillRecord[]]> = [
        ['当前工作区', visible.filter(skill => skill.source === '.agents/skills')],
        ['项目技能', visible.filter(skill => skill.source !== '.agents/skills')],
        ['共享技能', shared.filter(skill => matches(skill.name, skill.description, skill.path))],
    ];
    const run = async (work: () => Promise<void>) => {
        setPending(true);
        try {
            await work();
            setError('');
            const next = await load();
            setRecords(next.workspace);
            setCanvas(next.library);
            setShared(next.sharedSkills);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : '技能操作失败');
        } finally {
            setPending(false);
        }
    };
    const importPackage = (zip: boolean) => run(async () => {
        setNotice('');
        const selected = await open({ directory: !zip, multiple: false, title: zip ? '导入技能 ZIP' : '导入完整技能文件夹', ...(zip ? { filters: [{ name: 'ZIP', extensions: ['zip'] }] } : {}) });
        if (!selected || Array.isArray(selected)) return;
        const target = destination === 'shared' ? await sharedHarnessSkillRoot() : rootPath;
        if (!target) throw new Error('请先选择工作区');
        const files = zip ? await readHarnessSkillZip(await readFile(selected)) : await readHarnessSkillFolder(selected);
        if (destination === 'shared') await mkdir(target, { recursive: true });
        const names = await importHarnessSkills(target, files);
        setNotice(`已导入 ${names.length} 个技能：${names.join('、')}`);
    });
    const skillTarget = async (skill: WorkspaceSkillRecord) => ({ root: skill.path.startsWith('shared:') ? await sharedHarnessSkillRoot() : rootPath || '', path: skill.path.replace(/^shared:/, '') });
    return <>
        <h2>{tUi('技能')}</h2>
        <p>{tUi('管理工作区和共享技能。启停会更新所选技能的调用设置；画布技能只读。')}</p>
        {error && <p role="alert" className="studio-harness-error">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <section className="studio-harness-preset-editor">
            <strong>{tUi('导入完整技能包')}</strong>
            <p>{tUi('保留 SKILL.md、脚本、参考文档和素材；支持一个或多个技能。同名技能保留原文件，导入时不运行脚本。')}</p>
            <fieldset><legend>{tUi('安装位置')}</legend><label><input type="radio" name="skill-import-target" checked={destination === 'workspace'} disabled={busy || pending || !rootPath} onChange={() => setDestination('workspace')} />{tUi('当前工作区')}</label><label><input type="radio" name="skill-import-target" checked={destination === 'shared'} disabled={busy || pending} onChange={() => setDestination('shared')} />{tUi('共享技能（所有工作区）')}</label></fieldset>
            <div><button type="button" disabled={busy || pending || (destination === 'workspace' && !rootPath)} onClick={() => void importPackage(false)}>{tUi(pending ? '正在处理…' : '导入文件夹')}</button><button type="button" disabled={busy || pending || (destination === 'workspace' && !rootPath)} onClick={() => void importPackage(true)}>{tUi('导入 ZIP')}</button></div>
        </section>
        <label className="studio-harness-search"><Search size={15} /><input aria-label={tUi('搜索技能')} placeholder={tUi('搜索技能')} value={query} onChange={event => setQuery(event.target.value)} /></label>
        {rootPath ? <form className="studio-harness-preset-editor" onSubmit={event => {
            event.preventDefault();
            const nextName = name;
            const nextDescription = description;
            void run(async () => {
                await createWorkspaceSkill(rootPath, nextName, nextDescription);
                setName('');
                setDescription('');
            });
        }}>
            <label>{tUi('技能名称')}<input aria-label={tUi('技能名称')} required maxLength={48} value={name} onChange={event => setName(event.target.value)} /></label>
            <label>{tUi('说明')}<input aria-label={tUi('技能说明')} required maxLength={200} value={description} onChange={event => setDescription(event.target.value)} /></label>
            <div><button type="submit" disabled={busy || pending}>{tUi('新建到当前工作区')}</button></div>
        </form> : <p>{tUi('选择一个本地工作区后，可以新建和管理 SKILL.md。')}</p>}
        {groups.map(([title, skills]) => skills.length ? <section key={title} className="studio-harness-plugin-section">
            <h3>{tUi(title)}</h3>
            <div className="studio-harness-plugin-grid">{skills.map(skill => <article key={skill.path}>
                <div className="studio-harness-upstream-heading"><strong>{skill.name}</strong><span>{tUi(skill.path.startsWith('shared:') ? '共享技能' : SOURCE_LABEL[skill.source])}</span></div>
                <p>{skill.description}</p>
                <code>{skill.path}</code>
                <label><input type="checkbox" checked={skill.enabled} disabled={busy || pending} onChange={event => { const enabled = event.target.checked; void run(async () => { const target = await skillTarget(skill); await setWorkspaceSkillEnabled(target.root, target.path, enabled); }); }} />{tUi('允许模型调用')}</label>
                {skill.deletable && <button type="button" disabled={busy || pending} onClick={() => {
                    if (!window.confirm(tUi('删除技能 {0}？文件会移到 .agents/skills/.trash。', skill.name))) return;
                    void run(async () => { const target = await skillTarget(skill); await archiveWorkspaceSkill(target.root, target.path); });
                }}>{tUi('删除')}</button>}
            </article>)}</div>
        </section> : null)}
        {library.length ? <section className="studio-harness-plugin-section">
            <h3>{tUi('画布技能')}</h3>
            <div className="studio-harness-plugin-grid">{library.map(skill => <article key={skill.path}>
                <div className="studio-harness-upstream-heading"><strong>{skill.name}</strong><span>{tUi('只读')}</span></div>
                <p>{skill.description}</p>
                <code>{skill.path}</code>
            </article>)}</div>
        </section> : null}
        {!groups.some(([, skills]) => skills.length) && !library.length && <p>{tUi('没有匹配的技能')}</p>}
    </>;
}
