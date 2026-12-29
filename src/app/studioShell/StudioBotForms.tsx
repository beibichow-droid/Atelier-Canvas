import { StudioBotRoleEditor } from './StudioBotRoleEditor';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { BotAvatar, BotAvatarPicker, randomBotLook } from './StudioBotAvatar';
import { botNameProblem, createStudioBot, type BotProfile } from './studioBots';
import { getStudioHomeChat } from './studioHomeChat';
import { StudioBotModelControls } from './StudioBotModelControls';
import { StudioBotSelect } from './StudioBotSelect';

export const BOT_KIND_LABELS = { general: '通用助手', image: '生图创作', ui: 'UI 制作', chief: '总管协作' };
export function BotFormFrame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
    useEffect(() => { const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.node-dropdown-menu, .harness-model-picker, .studio-bot-select-menu, [data-platform-group-picker-menu]')) onClose(); }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, [onClose]);
    return <main className="studio-bot-form-page"><header><button type="button" className="studio-bot-icon-button" aria-label="返回对话" onClick={onClose}><ArrowLeft size={17} /></button><strong>{title}</strong><button type="button" className="studio-bot-icon-button" aria-label="关闭创建页面" onClick={onClose}><X size={17} /></button></header><div className="studio-bot-form-scroll">{children}</div></main>;
}
export function CreateBotForm({ onClose, onCreated, initialName = '' }: { onClose: () => void; onCreated: (id: string) => void; initialName?: string }) {
    const [avatar, setAvatar] = useState(randomBotLook), [name, setName] = useState(initialName), [model, setModel] = useState(() => ({ modelId: getStudioHomeChat().modelId, effort: getStudioHomeChat().effort, platformGroup: undefined } as Pick<BotProfile, 'modelId' | 'effort' | 'platformGroup'>));
    const [kind, setKind] = useState<NonNullable<BotProfile['kind']>>('general'), [instructions, setInstructions] = useState('');
    const [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const submitting = useRef(false);
    const problem = name ? botNameProblem(name) : '';
    const submit = async () => {
        if (submitting.current) return;
        const problem = botNameProblem(name); if (problem) { setError(problem); return; }
        submitting.current = true; setBusy(true); setError('');
        try { const id = await createStudioBot({ name, kind, role: BOT_KIND_LABELS[kind], instructions: instructions.trim() || `按用户需求完成${BOT_KIND_LABELS[kind]}工作，使用已有工具与已绑定技能。`, ...model, imageModelId: '', skills: [], avatar }); onCreated(id); }
        catch (error) { setError(String(error)); } finally { submitting.current = false; setBusy(false); }
    };
    return <BotFormFrame title="创建 Bot" onClose={onClose}><form className="studio-bot-form-card" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <div className="studio-bot-create-preview"><BotAvatar look={avatar} size={88} chief={kind === 'chief'} /><strong>{name.trim() || '新 Bot'}</strong></div>
        <fieldset disabled={busy}><label className="studio-bot-field-title">形象</label><BotAvatarPicker value={avatar} onChange={setAvatar} onError={error => setError(String(error))} />
            <label className="studio-bot-field">名字<input autoFocus aria-label="新 Bot 名字" value={name} placeholder="新 Bot" maxLength={40} onChange={event => setName(event.target.value)} /></label>
            {problem && <p className="studio-bot-form-error">{problem}</p>}
            <label className="studio-bot-field-title">模型</label><StudioBotModelControls bot={{ id: 'create', name: name || '新 Bot', role: '', instructions, imageModelId: '', skills: [], ...model }} disabled={busy} onChange={patch => setModel(current => ({ ...current, ...patch }))} />
            <p className="studio-bot-muted">Bot 会使用所选模型、思考程度和 Key。以后可以在详情里修改。</p>
            <details className="studio-bot-create-more"><summary>角色与职责</summary><div className="studio-bot-field">工作类型<StudioBotSelect label="新 Bot 工作类型" value={kind} onSelect={value => setKind(value as typeof kind)} disabled={busy} options={Object.entries(BOT_KIND_LABELS).map(([value, label]) => ({ value, label }))} /></div><StudioBotRoleEditor bot={{ id: 'create', name, role: BOT_KIND_LABELS[kind], kind, instructions, imageModelId: '', skills: [], ...model }} disabled={busy} onChange={setInstructions} /></details>
        </fieldset>{error && <p role="alert" className="studio-bot-form-error">{error}</p>}<footer><button type="button" onClick={onClose}>取消</button><button type="submit" className="is-primary" disabled={busy || !!problem || !name.trim()}>{busy ? '正在创建…' : '创建'}</button></footer>
    </form></BotFormFrame>;
}
