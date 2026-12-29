import { useEffect, useRef, useState } from 'react';
import { Bold, FileText, Heading1, Heading2, Heading3, Italic, List, ListOrdered, LoaderCircle, Sparkles, X } from 'lucide-react';
import { configureStudioBot, type BotProfile } from './studioBots';
import { suggestBotRole } from './studioBotRole';

function wrapSelection(
    textarea: HTMLTextAreaElement,
    value: string,
    onChange: (next: string) => void,
    prefix: string,
    suffix = '',
    linePrefix = false,
) {
    const start = textarea.selectionStart ?? value.length;
    const end = textarea.selectionEnd ?? value.length;
    if (linePrefix) {
        const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const next = value.slice(0, lineStart) + prefix + value.slice(lineStart);
        onChange(next);
        requestAnimationFrame(() => {
            textarea.focus();
            textarea.setSelectionRange(start + prefix.length, end + prefix.length);
        });
        return;
    }
    const selected = value.slice(start, end) || '文字';
    const next = value.slice(0, start) + prefix + selected + suffix + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
}

/** Muse-style full-workspace IDENTITY.md document editor backed by real Bot profile fields. */
export function StudioBotIdentityEditor({ bot, disabled, onOpenSkills, onClose }: {
    bot: BotProfile;
    disabled: boolean;
    onOpenSkills: () => void;
    onClose: () => void;
}) {
    const [name, setName] = useState(bot.name);
    const [role, setRole] = useState(bot.role);
    const [instructions, setInstructions] = useState(bot.instructions);
    const [aiBusy, setAiBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const editorRef = useRef<HTMLTextAreaElement>(null);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        setName(bot.name);
        setRole(bot.role);
        setInstructions(bot.instructions);
    }, [bot.id]);

    useEffect(() => () => abortRef.current?.abort(), []);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const save = (patch: Partial<Pick<BotProfile, 'name' | 'role' | 'instructions'>>) => {
        if (disabled) return;
        try {
            configureStudioBot(bot.id, patch);
            setNotice('已自动保存');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : String(error));
        }
    };

    const runAssist = async () => {
        if (disabled || aiBusy || !name.trim()) return;
        const controller = new AbortController();
        abortRef.current = controller;
        setAiBusy(true);
        setNotice('');
        try {
            const draft = await suggestBotRole({ ...bot, name, role, instructions }, controller.signal);
            if (controller.signal.aborted) return;
            setInstructions(draft);
            save({ instructions: draft });
        } catch (error) {
            if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : String(error));
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            setAiBusy(false);
        }
    };

    const format = (prefix: string, suffix = '', linePrefix = false) => {
        if (disabled || !editorRef.current) return;
        wrapSelection(editorRef.current, instructions, next => {
            setInstructions(next);
            save({ instructions: next });
        }, prefix, suffix, linePrefix);
    };

    return <div className="studio-bot-identity-doc" role="dialog" aria-modal="false" aria-label="IDENTITY.md 身份编辑">
        <header className="studio-bot-identity-doc-header">
            <div className="studio-bot-identity-doc-title">
                <FileText size={15} />
                <strong>IDENTITY.md</strong>
            </div>
            <div className="studio-bot-identity-doc-tools" role="toolbar" aria-label="文档格式">
                <button type="button" title="加粗" disabled={disabled} onClick={() => format('**', '**')}><Bold size={14} /></button>
                <button type="button" title="斜体" disabled={disabled} onClick={() => format('*', '*')}><Italic size={14} /></button>
                <span className="studio-bot-identity-doc-sep" aria-hidden="true" />
                <button type="button" title="一级标题" disabled={disabled} onClick={() => format('# ', '', true)}><Heading1 size={14} /></button>
                <button type="button" title="二级标题" disabled={disabled} onClick={() => format('## ', '', true)}><Heading2 size={14} /></button>
                <button type="button" title="三级标题" disabled={disabled} onClick={() => format('### ', '', true)}><Heading3 size={14} /></button>
                <span className="studio-bot-identity-doc-sep" aria-hidden="true" />
                <button type="button" title="无序列表" disabled={disabled} onClick={() => format('- ', '', true)}><List size={14} /></button>
                <button type="button" title="有序列表" disabled={disabled} onClick={() => format('1. ', '', true)}><ListOrdered size={14} /></button>
            </div>
            <div className="studio-bot-identity-doc-actions">
                <button type="button" className="studio-bot-doc-focus-split" onClick={onOpenSkills}>
                    <Sparkles size={12} />
                    <span>技能 {bot.skills.length ? `· ${bot.skills.length}` : ''}</span>
                </button>
                <button type="button" className="studio-bot-icon-button" aria-label="关闭身份文档" title="关闭（Esc）" onClick={onClose}>
                    <X size={17} />
                </button>
            </div>
        </header>
        <div className="studio-bot-identity-doc-scroll">
            <article className="studio-bot-identity-doc-paper">
                <blockquote className="studio-bot-identity-doc-note">
                    <strong>关于此文件。</strong> 这是 {name || bot.name} 描述自身定位、性格与工作方式的地方。每次对话开始时 Bot 会自动读取这份设定，并保持语气与能力一致。你可以随时修改，更改会自动保存。
                </blockquote>
                <input
                    className="studio-bot-identity-doc-h1"
                    aria-label="Bot 名称"
                    value={name}
                    maxLength={40}
                    disabled={disabled}
                    placeholder="给它起个名字"
                    onChange={event => setName(event.target.value)}
                    onBlur={() => {
                        if (name.trim()) save({ name: name.trim() });
                        else setName(bot.name);
                    }}
                />
                <div className="studio-bot-identity-doc-meta">
                    <label>
                        <span>角色定位</span>
                        <input
                            value={role}
                            maxLength={60}
                            disabled={disabled}
                            placeholder="例如：电商视觉设计师 / 严谨的产品顾问"
                            onChange={event => {
                                setRole(event.target.value);
                                save({ role: event.target.value });
                            }}
                        />
                    </label>
                    <div className="studio-bot-identity-doc-skills">
                        <span>已绑技能</span>
                        <button type="button" onClick={onOpenSkills}>
                            {bot.skills.length ? bot.skills.map(skill => skill.name).join('、') : '点击选择画布技能'}
                        </button>
                    </div>
                </div>
                <div className="studio-bot-identity-doc-body-head">
                    <span>行为设定与工作风格</span>
                    <button type="button" className="studio-bot-identity-doc-ai" disabled={disabled || aiBusy || !name.trim()} onClick={() => void runAssist()}>
                        {aiBusy ? <LoaderCircle size={12} className="studio-bot-spin" /> : <Sparkles size={12} />}
                        <span>{aiBusy ? '正在起草…' : 'AI 辅助编写'}</span>
                    </button>
                </div>
                <textarea
                    ref={editorRef}
                    className="studio-bot-identity-doc-textarea"
                    aria-label="IDENTITY.md 正文"
                    value={instructions}
                    disabled={disabled}
                    maxLength={4000}
                    rows={14}
                    placeholder={'用自然语言描述它的职责、偏好与沟通语气。\n\n例如：\n- 性格：温和、清晰、不废话\n- 工作习惯：先确认关键目标，再给出可执行方案'}
                    onChange={event => {
                        setInstructions(event.target.value);
                        save({ instructions: event.target.value });
                    }}
                />
                <footer className="studio-bot-identity-doc-status" role="status">
                    {disabled ? '任务运行中，完成后可编辑' : notice || '修改自动保存 · 下次任务生效'}
                </footer>
            </article>
        </div>
    </div>;
}
