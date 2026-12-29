import { useState } from 'react';
import type { Episode } from '../../hooks/useScriptWriter';
import { episodeSource, type ScriptShot } from './scriptWriterWorkflow';
import { tUi } from '../../i18n/uiLanguage';

export function ScriptEpisodeEditor({ episode, busy, onUpdate, onStory, onScript }: {
    episode: Episode; busy: boolean; onUpdate: (id: string, updates: Partial<Episode>) => void;
    onStory?: (id: string) => void; onScript: (id: string) => void;
}) {
    const [field, setField] = useState<'outline' | 'content' | 'expandedScript'>(episode.content ? 'content' : episode.expandedScript ? 'expandedScript' : 'outline');
    const labels = { outline: '本集梗概', content: '故事正文', expandedScript: '场次剧本' };
    return <div className="sw-episode-editor">
        <div className="sw-mode" aria-label={tUi('本集创作阶段')}>
            {(['outline', 'content', 'expandedScript'] as const).map(key => <button key={key} aria-pressed={field === key} onClick={() => setField(key)}>{tUi(labels[key])}{episode[key]?.trim() && <small> ✓</small>}</button>)}
        </div>
        <textarea aria-label={tUi(labels[field])} value={episode[field] || ''} readOnly={busy}
            placeholder={tUi(field === 'outline' ? '写下本集的关键事件与结尾…' : field === 'content' ? '可手动填写或从梗概扩写故事，梗概会单独保留…' : '粘贴已有场次剧本，或从故事转换…')}
            onChange={e => onUpdate(episode.id, { [field]: e.target.value })} />
        <div className="sw-episode-actions">
            {onStory && <button className="sw-secondary" disabled={busy || !episodeSource(episode)} onClick={() => { setField('content'); onStory(episode.id); }}>{tUi('AI 扩写故事')}</button>}
            <button className="sw-secondary" disabled={busy || !episodeSource(episode)} onClick={() => { setField('expandedScript'); onScript(episode.id); }}>{tUi('转为场次剧本')}</button>
            <small>{tUi('各阶段独立保存')}</small>
        </div>
    </div>;
}

const columns = [['description', '内容分镜'], ['shot_type', '景别'], ['scene', '场景'], ['drama_action', '动作'], ['dialogue', '台词'], ['camera', '运镜'], ['duration', '秒数'], ['visual_prompt', '画面提示词'], ['ratio', '画幅']] as const;

export function ScriptShotTable({ episode, busy, style, onGenerate, onUpdate, onSend }: {
    episode: Episode; busy: boolean; style: string;
    onGenerate: (id: string, count: number, append: boolean, style?: string) => void;
    onUpdate: (id: string, updates: Partial<Episode>) => void; onSend?: (episode: Episode) => void;
}) {
    const [count, setCount] = useState(8);
    const [append, setAppend] = useState(true);
    const shots = episode.shots || [];
    const update = (index: number, field: keyof ScriptShot, value: string | number) => onUpdate(episode.id, { shots: shots.map((shot, i) => i === index ? { ...shot, [field]: value } : shot) });
    return <section className="sw-shot-table-section" aria-label={tUi('本集分镜表')}>
        <div className="sw-episode-actions">
            <strong>{tUi('分镜表')} · {shots.length}</strong>
            <label>{tUi('镜头数')} <input aria-label={tUi('生成镜头数')} type="number" min={1} max={60} value={count} disabled={busy} onChange={e => setCount(Math.max(1, Math.min(60, Math.floor(Number(e.target.value)) || 1)))} /></label>
            {shots.length > 0 && <label><input type="checkbox" checked={append} disabled={busy} onChange={e => setAppend(e.target.checked)} />{tUi('追加镜头')}</label>}
            <button className="sw-secondary" disabled={busy || !(episode.expandedScript?.trim() || episodeSource(episode))} onClick={() => onGenerate(episode.id, count, append && shots.length > 0, style)}>{tUi(shots.length && append ? '继续生成分镜' : '生成分镜表')}</button>
            {shots.length > 0 && onSend && <button className="sw-secondary" onClick={() => onSend(episode)}>{tUi('选择发送分镜')}</button>}
        </div>
        {shots.length > 0 ? <div className="sw-shot-table-scroll"><table><thead><tr><th>{tUi('镜号')}</th>{columns.map(([key, label]) => <th key={key}>{tUi(label)}</th>)}<th>{tUi('操作')}</th></tr></thead>
            <tbody>{shots.map((shot, index) => <tr key={shot.shot_no}><th>{shot.shot_no}</th>{columns.map(([key, label]) => <td key={key}>{key === 'duration'
                ? <input aria-label={tUi('镜头 {0} {1}', shot.shot_no, label)} type="number" min={0.1} step={0.1} value={shot.duration} disabled={busy} onChange={e => update(index, key, Math.max(0.1, Number(e.target.value) || 0.1))} />
                : <textarea aria-label={tUi('镜头 {0} {1}', shot.shot_no, label)} value={shot[key] ?? ''} readOnly={busy} onChange={e => update(index, key, e.target.value)} />}</td>)}
                <td><button aria-label={tUi('删除镜头 {0}', shot.shot_no)} disabled={busy} onClick={() => onUpdate(episode.id, { shots: shots.filter((_, i) => i !== index).map((item, i) => ({ ...item, shot_no: i + 1 })) })}>{tUi('删除')}</button></td>
            </tr>)}</tbody></table></div> : <p>{tUi('从本集故事或场次剧本生成。内容分镜两行：镜头语言，再写 @角色（表演）"台词"。')}</p>}
    </section>;
}
