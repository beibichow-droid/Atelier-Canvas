import { useState } from 'react';
import { localSkillProcessUrl, stopLocalSkillProcess, useLocalSkillProcesses } from '../../utils/localSkillProcesses';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHomeProcesses({ threadId, onPreview }: { threadId: string; onPreview: (url: string) => void }) {
    useUiLanguage();
    const processes = useLocalSkillProcesses().filter(item => item.threadId === threadId).slice(-6);
    return <div className="studio-home-activity">{processes.map(item => <details className="studio-home-command-output" key={item.id}>
        <summary><span>{item.command}</span><small>{tUi(({ starting: '服务启动中', running: '服务运行中', done: '已退出', error: '失败', stopped: '已停止' })[item.status])}</small></summary>
        <div className="studio-home-command-output__meta">{tUi("常驻服务 · 最长 10 分钟")}{item.code != null ? ` · exit ${item.code}` : ''}{['starting', 'running'].includes(item.status) ? tUi(" · 验收用完后可停止") : ''}</div>
        <pre>{item.output || '等待服务输出…'}</pre>
        {item.url && item.status === 'running' ? <button type="button" onClick={() => onPreview(item.url!)}>{tUi("打开网页预览")}</button> : null}
        {['starting', 'running'].includes(item.status) ? <button type="button" onClick={() => stopLocalSkillProcess(item.id, threadId)}>{tUi("停止服务")}</button> : null}
    </details>)}</div>;
}

export function StudioHomeProcessPreview({ url, onClose }: { url: string; onClose: () => void }) {
    useUiLanguage();
    const [revision, setRevision] = useState(0);
    const safe = localSkillProcessUrl(url);
    // A separate server origin allows module/HMR requests without giving it the app's origin.
    const separateOrigin = safe && (typeof location === 'undefined' || new URL(safe).origin !== location.origin);
    return <aside className="sketch-chat-memory-files-drawer sketch-chat-memory-files-drawer-dark dark is-inline is-code-workspace" aria-label={tUi("开发服务预览")}>
        <div className="local-skill-document-toolbar"><span className="min-w-0 flex-1 truncate" title={url}>{url}</span><button type="button" onClick={() => setRevision(n => n + 1)}>{tUi("刷新")}</button><button type="button" onClick={onClose}>{tUi("关闭")}</button></div>
        <p className="local-skill-document-info">{tUi("开发服务预览；若服务退出，请查看本任务的进程日志。")}</p>
        {safe && separateOrigin ? <iframe key={`${url}:${revision}`} title={tUi("开发服务网页")} className="local-skill-document-frame" style={{ flex: 1 }} src={safe} sandbox="allow-scripts allow-forms allow-same-origin" /> : <p>{tUi("请使用与应用不同端口的本地开发服务。")}</p>}
    </aside>;
}
