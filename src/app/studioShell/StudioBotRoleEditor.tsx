import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Sparkles } from 'lucide-react';
import type { BotProfile } from './studioBots';
import { suggestBotRole } from './studioBotRole';

export function StudioBotRoleEditor({ bot, disabled, onChange }: { bot: BotProfile; disabled: boolean; onChange: (instructions: string) => void }) {
    const [draft, setDraft] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const controller = useRef<AbortController>(), version = JSON.stringify(bot), latest = useRef(version), source = useRef('');
    latest.current = version;
    useEffect(() => { controller.current = undefined; setDraft(''); setError(''); setBusy(false); return () => controller.current?.abort(); }, [bot.id]);
    const suggest = async () => {
        if (controller.current) return;
        const abort = new AbortController(); controller.current = abort; source.current = version;
        setBusy(true); setError(''); setDraft('');
        try {
            const result = await suggestBotRole(bot, abort.signal);
            if (latest.current !== source.current) throw new Error('名称、模型或职责已修改，请按当前设置重新辅助编写');
            setDraft(result);
        } catch (error) { if (!abort.signal.aborted) setError(error instanceof Error ? error.message : String(error)); }
        finally { if (controller.current === abort) controller.current = undefined; if (!abort.signal.aborted) setBusy(false); }
    };
    return <div className="studio-bot-role-editor">
        <div className="studio-bot-role-heading"><span>职责</span><button type="button" className="studio-bot-text-button" disabled={disabled || busy || !bot.name.trim()} onClick={() => void suggest()}>{busy ? <LoaderCircle size={13} className="studio-bot-spin" /> : <Sparkles size={13} />}{busy ? '正在编写…' : 'AI 辅助编写'}</button></div>
        <textarea aria-label="职责" value={bot.instructions} disabled={disabled} rows={4} maxLength={4000} onChange={event => onChange(event.target.value)} />
        {busy && <button type="button" className="studio-bot-text-button" onClick={() => { controller.current?.abort(); controller.current = undefined; setBusy(false); }}>取消编写</button>}
        {error && <p role="alert" className="studio-bot-muted">{error}</p>}
        {draft && <div className="studio-bot-role-draft"><label>职责草稿<textarea aria-label="职责草稿" value={draft} rows={6} maxLength={4000} onChange={event => setDraft(event.target.value)} /></label><div className="studio-bot-role-heading"><button type="button" className="studio-bot-text-button" onClick={() => setDraft('')}>放弃草稿</button><button type="button" className="studio-bot-role-apply" disabled={disabled || !draft.trim()} onClick={() => { if (latest.current !== source.current) { setError('当前设置已修改，请重新编写，原职责已保留'); return; } onChange(draft.trim()); setDraft(''); }}>应用职责</button></div></div>}
    </div>;
}
