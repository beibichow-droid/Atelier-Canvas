import { useState } from 'react';
import { Check, ThumbsUp, ListChecks } from 'lucide-react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useStudioContentTheme } from '../studioShell/studioContentTheme';
import { MemoryDialog } from './ProjectMemoryDialog';
import { saveProjectMemoryFeedback, type MemoryFeedbackResult } from './projectMemoryFeedback';

export default function ProjectMemoryFeedbackDialog({ result, isCurrent, onClose, onSaved }: {
    result: MemoryFeedbackResult; isCurrent: () => boolean; onClose: () => void; onSaved: () => void;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [kind, setKind] = useState<'approved' | 'correction'>('approved');
    const [task, setTask] = useState(result.task);
    const [rule, setRule] = useState('');
    const [reuse, setReuse] = useState(result.projectId ? 'project' : 'similar');
    const [dropdown, setDropdown] = useState<NodeDropdownActive>(null);
    const [error, setError] = useState('');
    return <MemoryDialog title="把这次反馈留给下一次" onClose={onClose}>
        <form onSubmit={event => {
            event.preventDefault();
            if (!isCurrent()) { setError(tUi('画布已切换，请在当前结果上重新记录。')); return; }
            const saved = saveProjectMemoryFeedback({ result, kind, task, rule, reuse: reuse as 'project' | 'similar' });
            if (!saved) { setError(tUi('请写明适用场景和具体做法；已遗忘的同一经验需要先在回收站恢复。')); return; }
            onSaved(); onClose();
        }}>
            <p className="zm-feedback-source">{result.label}</p>
            <div className="zm-feedback-kinds" aria-label={tUi('反馈类型')}>
                <button type="button" aria-pressed={kind === 'approved'} onClick={() => setKind('approved')}><ThumbsUp size={15} />{tUi('认可的做法')}</button>
                <button type="button" aria-pressed={kind === 'correction'} onClick={() => setKind('correction')}><ListChecks size={15} />{tUi('需要避免的问题')}</button>
            </div>
            <label className="zm-field"><span>{tUi('适用场景')}</span><input required minLength={2} maxLength={160} value={task} onChange={event => setTask(event.target.value)} placeholder={tUi('例如：角色海报、视频分镜、商品主图')} /></label>
            <label className="zm-field"><span>{tUi(kind === 'approved' ? '下次继续保持什么' : '下次具体怎么做')}</span><textarea autoFocus required minLength={6} maxLength={1200} value={rule} onChange={event => { setRule(event.target.value); setError(''); }} placeholder={tUi(kind === 'approved' ? '例如：角色轮廓完整，标题放在留白区；下次同类海报继续采用这个做法。' : '例如：不要改变参考角色的服装与配色，生成前逐项核对。')} /></label>
            <label className="zm-field"><span>{tUi('使用范围')}</span><NodeParamDropdown scopeId="memory-feedback" dropdownType="reuse" value={reuse} options={[...(result.projectId ? [{ value: 'project', label: '仅当前画布' }] : []), { value: 'similar', label: result.botMemory ? result.botMemory.name + ' · 后续相似创作' : '以后的相似创作' }]} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={setReuse} ariaLabel="经验使用范围" menuPlacement="auto" trackAnchorAnimation={false} /></label>
            {result.sourcePrompt && <details className="zm-sources"><summary>{tUi('查看这次生成的提示词')}</summary><blockquote>{result.sourcePrompt}</blockquote></details>}
            <p className="zm-source-note">{tUi('只复用你写明的做法。当前创作要求优先，随时可在知序中编辑或暂停。')}</p>
            {error && <p role="alert">{error}</p>}
            <footer><button type="button" className="zm-button" onClick={onClose}>{tUi('取消')}</button><button type="submit" className="zm-button is-primary" disabled={task.trim().length < 2 || rule.trim().length < 6}><Check size={15} />{tUi('保存并用于后续创作')}</button></footer>
        </form>
    </MemoryDialog>;
}
