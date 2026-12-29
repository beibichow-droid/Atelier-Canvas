import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, FolderOpen, Pencil, Save, X } from 'lucide-react';
import { marked } from 'marked';
import { addSavedSkill, getSavedSkills, updateSavedSkill } from '../../config/savedSkills';
import {
    SKILL_CARD_SAVED_EVENT,
    SkillSaveState,
    collectSkillThumbImages,
    findSimilarSkill,
    initSkillSaveState,
    pickSkillThumbStack,
    planSkillCardFooter,
    skillCardStatusLabel,
    skillStorageKey,
    skillThumbStyle,
    type ChatSkillArtifact,
    type SkillThumbImage,
} from '../../utils/skillCreator';
import { LocalSkillDocumentView } from './LocalSkillDocumentView';
import { revealLocalSkillPath } from '../../utils/localSkillWorkspace';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function renderSkillMarkdown(content: string): string {
    try {
        // frontmatter 显示为两列信息表，避免被当成 setext 标题渲染成大字
        const md = content.replace(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/, (_m, yaml: string) => {
            const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const rows = yaml.split(/\r?\n/).map((line) => line.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean)
                .map((m) => `<tr><th>${esc(m![1])}</th><td>${esc(m![2].replace(/^["']|["']$/g, ''))}</td></tr>`).join('');
            return rows ? `<table class="skill-frontmatter"><tbody>${rows}</tbody></table>\n\n` : '';
        });
        return marked.parse(md) as string;
    } catch {
        return content;
    }
}

function toast(ok: boolean, message: string) {
    const w = window as any;
    if (ok) w.__toastSuccess?.(message);
    else w.__toastError?.(message);
}

function SkillThumbStack({
    images,
    loading,
}: {
    images: SkillThumbImage[];
    loading?: boolean;
}) {
    useUiLanguage();
    const [hover, setHover] = useState(false);
    const stack = pickSkillThumbStack(images.length, { loading, hover });
    if (!stack.length) return null;
    return (
        <div
            className="sketch-chat-skill-thumbs"
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            aria-hidden
        >
            {stack.map((pos, index) => {
                const image = loading ? undefined : images[index];
                return (
                    <div
                        key={`${image?.url || 'thumb'}-${index}`}
                        className={`sketch-chat-skill-thumb ${loading ? 'is-loading' : ''}`}
                        style={skillThumbStyle(pos)}
                    >
                        {image?.url ? <img src={image.url} alt={image.alt || ''} /> : null}
                    </div>
                );
            })}
        </div>
    );
}

export function ChatSkillCardSkeleton({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    return (
        <div
            className={`sketch-chat-skill-card sketch-chat-skill-card-skeleton ${isDark ? 'sketch-chat-skill-card-dark' : ''}`}
            aria-busy
            aria-label={tUi("正在生成 Skill")}
        >
            <div className="sketch-chat-skill-card-head">
                <SkillThumbStack images={[]} loading />
                <div className="sketch-chat-skill-card-meta">
                    <div className="sketch-chat-skill-skel" style={{ width: '72%' }} />
                    <div className="sketch-chat-skill-skel" style={{ width: '48%' }} />
                </div>
            </div>
        </div>
    );
}

export function ChatSkillCard({
    artifact,
    isDark,
    taskId,
    thumbs,
    creating,
    onSaved,
    onChange,
}: {
    artifact: ChatSkillArtifact;
    isDark: boolean;
    taskId?: string;
    thumbs?: SkillThumbImage[] | Array<{ preview?: string; url?: string; name?: string }>;
    creating?: boolean;
    onSaved?: (savedId: string, saveKind: 'create' | 'update') => void;
    onChange?: (next: ChatSkillArtifact) => void;
}) {
    useUiLanguage();
    const [skill, setSkill] = useState(artifact);
    const [saveState, setSaveState] = useState<SkillSaveState>(() =>
        initSkillSaveState(
            typeof localStorage === 'undefined' ? undefined : localStorage,
            taskId || '',
            artifact.savedId,
        ),
    );
    const [editing, setEditing] = useState(false);
    const [discarding, setDiscarding] = useState(false);
    const [draft, setDraft] = useState(artifact);
    const [preview, setPreview] = useState(false);
    const images = useMemo(
        () => collectSkillThumbImages(thumbs as Array<{ preview?: string; url?: string; name?: string }> | undefined),
        [thumbs],
    );
    const similar = useMemo(
        () => findSimilarSkill(getSavedSkills(), skill.name),
        [skill.name, saveState],
    );
    const footer = planSkillCardFooter(saveState, { hidden: creating });
    const status = skillCardStatusLabel({
        saveState,
        saveKind: skill.saveKind,
        similarName: similar && !skill.savedId ? similar.name : undefined,
    });

    useEffect(() => {
        setSkill(artifact);
        setSaveState(
            initSkillSaveState(
                typeof localStorage === 'undefined' ? undefined : localStorage,
                taskId || '',
                artifact.savedId,
            ),
        );
    }, [artifact, taskId]);

    useEffect(() => {
        if (!preview) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [preview]);

    const persistDraft = (next: ChatSkillArtifact) => {
        setSkill(next);
        onChange?.(next);
    };

    const openEdit = () => {
        setDraft(skill);
        setDiscarding(false);
        setEditing(true);
    };

    const closeEdit = (force = false) => {
        const dirty =
            draft.name !== skill.name ||
            draft.description !== skill.description ||
            draft.content !== skill.content;
        if (dirty && !force) {
            setDiscarding(true);
            return;
        }
        setEditing(false);
        setDiscarding(false);
    };

    const persist = async () => {
        if (saveState === SkillSaveState.Saving || skill.savedId) return;
        setSaveState(SkillSaveState.Saving);
        try {
            const existing = findSimilarSkill(getSavedSkills(), skill.name);
            let savedId = '';
            let saveKind: 'create' | 'update' = 'create';
            if (existing) {
                updateSavedSkill(existing.id, {
                    name: skill.name,
                    content: skill.content,
                    description: skill.description,
                });
                savedId = existing.id;
                saveKind = 'update';
            } else {
                const item = addSavedSkill({
                    name: skill.name,
                    content: skill.content,
                    description: skill.description,
                });
                savedId = item.id;
            }
            if (taskId) localStorage.setItem(skillStorageKey(taskId), '1');
            const next = { ...skill, savedId, saveKind };
            persistDraft(next);
            setSaveState(SkillSaveState.Saved);
            setEditing(false);
            window.dispatchEvent(
                new CustomEvent(SKILL_CARD_SAVED_EVENT, {
                    detail: { taskId, skill: next },
                }),
            );
            onSaved?.(savedId, saveKind);
            toast(true, saveKind === 'update' ? '已更新 Skill 库中的同名技能' : '已保存到 Skill 库');
        } catch {
            setSaveState(SkillSaveState.Unsaved);
            toast(false, '保存失败，请再试一次');
        }
    };

    return (
        <>
            <div className={`sketch-chat-skill-card ${isDark ? 'sketch-chat-skill-card-dark' : ''}`}>
                <div className="sketch-chat-skill-card-head">
                    <div className="sketch-chat-skill-card-meta">
                        <div className="sketch-chat-skill-card-kicker">{status}</div>
                        <div className="sketch-chat-skill-card-name">{skill.name}</div>
                        {skill.description ? (
                            <div className="sketch-chat-skill-card-desc">{skill.description}</div>
                        ) : null}
                    </div>
                    <SkillThumbStack images={images} />
                </div>
                {editing ? (
                    <div className="sketch-chat-skill-editor">
                        <label>
                            <span>{tUi("名称")}</span>
                            <input
                                value={draft.name}
                                maxLength={30}
                                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                            />
                        </label>
                        <label>
                            <span>{tUi("描述")}</span>
                            <input
                                value={draft.description}
                                maxLength={80}
                                onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
                            />
                        </label>
                        <label>
                            <span>Markdown</span>
                            <textarea
                                className="rh-scroll-minimal"
                                rows={8}
                                value={draft.content}
                                onChange={(e) => setDraft((prev) => ({ ...prev, content: e.target.value }))}
                            />
                        </label>
                        {discarding ? (
                            <div className="sketch-chat-skill-editor-discard">
                                <span>{tUi("放弃未保存的更改？离开后无法恢复。")}</span>
                                <button type="button" onClick={() => setDiscarding(false)}>
                                    {tUi("取消")}</button>
                                <button type="button" className="is-danger" onClick={() => closeEdit(true)}>
                                    {tUi("放弃")}</button>
                            </div>
                        ) : (
                            <div className="sketch-chat-skill-editor-bar">
                                <button type="button" onClick={() => closeEdit()}>
                                    {tUi("取消")}</button>
                                <button
                                    type="button"
                                    className="is-primary"
                                    onClick={() => {
                                        persistDraft({ ...skill, ...draft });
                                        setEditing(false);
                                        setDiscarding(false);
                                    }}
                                >
                                    {tUi("完成")}</button>
                            </div>
                        )}
                    </div>
                ) : null}
                {footer.renderFooter ? (
                    <div className="sketch-chat-skill-card-foot">
                        {footer.showEdit ? (
                            <button type="button" onClick={openEdit} title={tUi("编辑名称、描述和正文")} aria-label={tUi("编辑")}>
                                <Pencil size={14} />
                            </button>
                        ) : null}
                        {skill.packagePath ? (
                            <button
                                type="button"
                                title={skill.packagePath}
                                onClick={() => void revealLocalSkillPath(skill.packagePath!).catch((err) => toast(false, err instanceof Error ? err.message : String(err)))}
                            >
                                <FolderOpen size={12} />
                                {tUi("打开文件夹")}</button>
                        ) : null}
                        <button type="button" onClick={() => setPreview(true)}>
                            <Eye size={12} />
                            {tUi("预览")}</button>
                        {footer.showSave ? (
                            <button
                                type="button"
                                className="is-primary"
                                disabled={footer.saveDisabled}
                                onClick={() => void persist()}
                            >
                                <Save size={12} />
                                {footer.saveDisabled ? tUi("保存中…") : similar ? tUi("更新到 Skill 库") : tUi("保存为我的 Skill")}
                            </button>
                        ) : null}
                        {footer.showSavedTag ? (
                            <div className="sketch-chat-skill-card-saved">
                                {skill.saveKind === 'update' ? tUi("已更新") : tUi("已保存")}
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </div>
            {preview
                ? createPortal(
                    <div className="sketch-chat-skill-modal-mask" onMouseDown={() => setPreview(false)}>
                        <div
                            className={`sketch-chat-skill-modal ${isDark ? 'sketch-chat-skill-modal-dark' : ''}`}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="sketch-chat-skill-modal-head">
                                <div>
                                    <div className="sketch-chat-skill-card-name">{skill.name}</div>
                                    {skill.description ? (
                                        <div className="sketch-chat-skill-card-desc">{skill.description}</div>
                                    ) : null}
                                </div>
                                <button type="button" aria-label={tUi("关闭")} onClick={() => setPreview(false)}>
                                    <X size={16} />
                                </button>
                            </div>
                            <div className="sketch-chat-skill-modal-doc">
                                <LocalSkillDocumentView
                                    isDark={isDark}
                                    file={{ kind: 'text', relPath: 'SKILL.md', raw: skill.content, html: renderSkillMarkdown(skill.content) }}
                                />
                            </div>
                        </div>
                    </div>,
                    document.body,
                )
                : null}
        </>
    );
}
