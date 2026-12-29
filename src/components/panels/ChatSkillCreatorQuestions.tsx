import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { SkillCreatorQuestion } from '../../utils/skillCreator';
import {
    formatSkillCreatorAnswers,
    isRecommendedSkillOption,
    isSkillCreatorInternalChannelQuestion,
    isSkillCreatorInternalChannelText,
} from '../../utils/skillCreator';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ChatSkillCreatorQuestions({
    questions,
    isDark,
    disabled,
    submitted,
    answerText,
    compact = false,
    onSubmit,
}: {
    questions: SkillCreatorQuestion[];
    isDark: boolean;
    disabled?: boolean;
    submitted?: boolean;
    answerText?: string;
    compact?: boolean;
    onSubmit: (answerText: string) => void;
}) {
    useUiLanguage();
    const visibleQuestions = useMemo(
        () => questions.filter((q) => !isSkillCreatorInternalChannelQuestion(q)),
        [questions],
    );
    const [index, setIndex] = useState(0);
    const [selected, setSelected] = useState<string[][]>(() => visibleQuestions.map(() => []));
    const [custom, setCustom] = useState<string[]>(() => visibleQuestions.map(() => ''));

    const total = visibleQuestions.length;
    const safeIndex = Math.min(index, Math.max(0, total - 1));
    const atEnd = safeIndex >= total - 1;
    const current = visibleQuestions[safeIndex];
    const canGo = useMemo(() => {
        if (!current) return false;
        return selected[safeIndex]?.length > 0 || Boolean(custom[safeIndex]?.trim());
    }, [current, custom, safeIndex, selected]);

    const toggle = (qIndex: number, value: string, mode: 'single' | 'multiple') => {
        setSelected((prev) => {
            const next = visibleQuestions.map((_, i) => [...(prev[i] || [])]);
            if (mode === 'single') {
                next[qIndex] = [value];
            } else {
                const row = next[qIndex];
                next[qIndex] = row.includes(value) ? row.filter((v) => v !== value) : [...row, value];
            }
            return next;
        });
        if (mode === 'single' && qIndex < visibleQuestions.length - 1) {
            window.setTimeout(() => setIndex(qIndex + 1), 80);
        }
    };

    const submit = (skipRemaining: boolean) => {
        if (skipRemaining) {
            const nextSelected = visibleQuestions.map((_, i) => [...(selected[i] || [])]);
            const nextCustom = visibleQuestions.map((_, i) => custom[i] || '');
            for (let i = safeIndex; i < visibleQuestions.length; i += 1) {
                if (!nextSelected[i]?.length && !String(nextCustom[i] || '').trim()) {
                    nextCustom[i] = '跳过这个问题';
                }
            }
            onSubmit(formatSkillCreatorAnswers(visibleQuestions, nextSelected, nextCustom));
            return;
        }
        onSubmit(formatSkillCreatorAnswers(visibleQuestions, selected, custom));
    };

    if (submitted && answerText?.trim()) {
        const rows = answerText
            .trim()
            .split(/\n(?=Q:\s*)/)
            .map((block) => {
                const match = /^Q:\s*(.+?)\nA:\s*([\s\S]+)$/.exec(block.trim());
                return match ? { q: match[1].trim(), a: match[2].replace(/\s+/g, ' ').trim() } : null;
            })
            .filter((row): row is { q: string; a: string } =>
                row !== null &&
                !isSkillCreatorInternalChannelText(row.q) &&
                !isSkillCreatorInternalChannelText(row.a),
            );
        return (
            <div className={`sketch-chat-skill-ask ${isDark ? 'sketch-chat-skill-ask-dark' : ''}${compact ? ' sketch-chat-skill-ask--composer' : ''}`}>
                <div className="sketch-chat-skill-ask-kicker">{tUi("已确认")}</div>
                {(rows.length ? rows : [{ q: '已确认', a: answerText.trim() }]).map((row, rowIndex) => (
                    <div key={`${row.q}-${rowIndex}`} className="sketch-chat-skill-ask-item is-done">
                        {total > 1 ? <div className="sketch-chat-skill-ask-title">Q{rowIndex + 1}. {row.q}</div> : (
                            <div className="sketch-chat-skill-ask-title">{row.q}</div>
                        )}
                        <div className="sketch-chat-skill-ask-answer">A: {row.a}</div>
                    </div>
                ))}
            </div>
        );
    }

    if (!current) return null;

    return (
        <div className={`sketch-chat-skill-ask ${isDark ? 'sketch-chat-skill-ask-dark' : ''}${compact ? ' sketch-chat-skill-ask--composer' : ''}`}>
            <div className="sketch-chat-skill-ask-kicker">
                <span>{tUi("提问")}</span>
                {total > 1 ? (
                    <div className="sketch-chat-composer-ask-pager">
                        <button
                            type="button"
                            className="sketch-chat-composer-ask-page-btn"
                            disabled={disabled || submitted || safeIndex <= 0}
                            aria-label={tUi("上一题")}
                            onClick={() => setIndex((value) => Math.max(0, value - 1))}
                        >
                            <ChevronLeft size={14} />
                        </button>
                        <em>{safeIndex + 1}/{total}</em>
                        <button
                            type="button"
                            className="sketch-chat-composer-ask-page-btn"
                            disabled={disabled || submitted || atEnd}
                            aria-label={tUi("下一题")}
                            onClick={() => {
                                if (!canGo) return;
                                setIndex(safeIndex + 1);
                            }}
                        >
                            <ChevronRight size={14} />
                        </button>
                    </div>
                ) : null}
            </div>
            <div className="sketch-chat-skill-ask-item">
                <div className="sketch-chat-skill-ask-title">
                    {total > 1 ? `${safeIndex + 1}. ${current.question}` : current.question}
                </div>
                <div className="sketch-chat-skill-ask-options">
                    {current.options.map((opt, optIndex) => {
                        if (opt.type === 'input') {
                            const active = Boolean(custom[safeIndex]?.trim());
                            return (
                                <label
                                    key={`input-${optIndex}`}
                                    className={`sketch-chat-skill-ask-option ${active ? 'is-active' : ''}`}
                                >
                                    <span className="sketch-chat-skill-ask-badge">
                                        {String.fromCharCode(65 + optIndex)}
                                    </span>
                                    <input
                                        type="text"
                                        disabled={disabled || submitted}
                                        placeholder={opt.content}
                                        value={custom[safeIndex] === '跳过这个问题' ? '' : custom[safeIndex] || ''}
                                        onFocus={() => {
                                            if (current.mode === 'single') {
                                                setSelected((prev) => {
                                                    const next = visibleQuestions.map((_, i) => [...(prev[i] || [])]);
                                                    next[safeIndex] = [];
                                                    return next;
                                                });
                                            }
                                        }}
                                        onChange={(e) => {
                                            const value = e.target.value;
                                            setCustom((prev) => {
                                                const next = visibleQuestions.map((_, i) => prev[i] || '');
                                                next[safeIndex] = value;
                                                return next;
                                            });
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key !== 'Enter' || !canGo) return;
                                            e.preventDefault();
                                            if (atEnd) submit(false);
                                            else setIndex(safeIndex + 1);
                                        }}
                                    />
                                </label>
                            );
                        }
                        const active = selected[safeIndex]?.includes(opt.content);
                        const recommended = isRecommendedSkillOption(opt.content);
                        return (
                            <button
                                key={`${opt.content}-${optIndex}`}
                                type="button"
                                disabled={disabled || submitted}
                                className={`sketch-chat-skill-ask-option ${active ? 'is-active' : ''} ${recommended ? 'is-recommended' : ''}`}
                                onClick={() => toggle(safeIndex, opt.content, current.mode)}
                            >
                                <span className="sketch-chat-skill-ask-badge">
                                    {String.fromCharCode(65 + optIndex)}
                                </span>
                                <span>{opt.content}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
            {total > 1 ? (
                <div className="sketch-chat-skill-ask-dots" aria-hidden>
                    {visibleQuestions.map((_, i) => (
                        <span key={i} className={i === safeIndex ? 'is-current' : i < safeIndex ? 'is-done' : ''} />
                    ))}
                </div>
            ) : null}
            <div className="sketch-chat-skill-ask-bar">
                <button type="button" disabled={disabled || submitted} onClick={() => submit(true)}>
                    {tUi("跳过")}</button>
                <button
                    type="button"
                    className="is-primary"
                    disabled={disabled || submitted || !canGo}
                    onClick={() => {
                        if (atEnd) submit(false);
                        else setIndex(safeIndex + 1);
                    }}
                >
                    {submitted ? tUi("已提交") : atEnd ? tUi("提交") : tUi("下一个")}
                </button>
            </div>
        </div>
    );
}
