import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ChatAgentAskQuestion, ChatAgentPendingChoice } from '../../types';
import {
    AGENT_ASK_SKIP_ALL,
    AGENT_ASK_SKIP_ONE,
    compileAskQuestions,
    normalizeAskDraft,
    shouldSubmitAskOnEnter,
} from '../../utils/chatAgentAskEngine';
import { parseChatAgentQuickReplies } from '../../utils/chatAgentQuickReplies';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type ChatAgentQuickReplyBarProps = {
    content: string;
    isDark: boolean;
    disabled?: boolean;
    agentPendingChoice?: ChatAgentPendingChoice;
    dismissed?: boolean;
    placement?: 'message' | 'composer';
    onQuickReply?: (sendText: string) => void;
    onResolveChoice?: (choiceId: string, choiceLabel?: string) => void;
};

function optionLetter(index: number): string {
    return String.fromCharCode(65 + index);
}

function ChatAgentAskWizard({
    questions,
    isDark,
    disabled,
    onResolveChoice,
}: {
    questions: ChatAgentAskQuestion[];
    isDark: boolean;
    disabled?: boolean;
    onResolveChoice?: (choiceId: string, choiceLabel?: string) => void;
}) {
    useUiLanguage();
    const [index, setIndex] = useState(0);
    const [drafts, setDrafts] = useState<Record<string, { selected: string[]; custom: string }>>({});
    const current = questions[index];
    if (!current) return null;
    const draft = drafts[current.id] || { selected: [], custom: '' };
    const isLast = index >= questions.length - 1;
    const options = current.options || [];
    const showCustom = options.some((item) => /其他/.test(item.label)) || options.length === 0;

    const patchDraft = (next: { selected: string[]; custom: string }) => {
        setDrafts((prev) => ({ ...prev, [current.id]: next }));
    };

    const goNext = (skipped?: boolean) => {
        const nextDrafts = skipped
            ? { ...drafts, [current.id]: { selected: [], custom: '' } }
            : { ...drafts, [current.id]: draft };
        if (!isLast) {
            setDrafts(nextDrafts);
            setIndex((value) => value + 1);
            return;
        }
        const compiled = compileAskQuestions(
            questions.map((item) => {
                const row = nextDrafts[item.id] || { selected: [], custom: '' };
                return {
                    question: item.question,
                    mode: item.mode === 'multiple' ? 'multiple' : 'single',
                    selected: row.selected,
                    custom: row.custom,
                };
            }),
        );
        onResolveChoice?.(compiled || AGENT_ASK_SKIP_ALL, compiled || AGENT_ASK_SKIP_ONE);
    };

    return (
        <div className={`sketch-chat-composer-ask ${isDark ? 'sketch-chat-composer-ask-dark' : ''}`}>
            <div className="sketch-chat-composer-ask-head">
                <div className="sketch-chat-composer-ask-kicker">{tUi("提问")}</div>
                <div className="sketch-chat-composer-ask-pager">
                    <button
                        type="button"
                        className="sketch-chat-composer-ask-page-btn"
                        disabled={disabled || index <= 0}
                        aria-label={tUi("上一题")}
                        onClick={() => setIndex((value) => Math.max(0, value - 1))}
                    >
                        <ChevronLeft size={14} />
                    </button>
                    <span>{index + 1}/{questions.length}</span>
                    <button
                        type="button"
                        className="sketch-chat-composer-ask-page-btn"
                        disabled={disabled || isLast}
                        aria-label={tUi("下一题")}
                        onClick={() => goNext()}
                    >
                        <ChevronRight size={14} />
                    </button>
                </div>
            </div>
            <div className="sketch-chat-composer-ask-title">{current.question}</div>
            {options.length > 0 ? (
                <div className="sketch-chat-composer-ask-chips">
                    {options.map((item, optionIndex) => {
                        const active = draft.selected.includes(item.label);
                        return (
                            <button
                                key={item.id}
                                type="button"
                                className={`sketch-chat-composer-ask-chip${active ? ' is-active' : ''}`}
                                disabled={disabled}
                                onClick={() => {
                                    if (current.mode === 'multiple') {
                                        patchDraft({
                                            selected: active
                                                ? draft.selected.filter((label) => label !== item.label)
                                                : [...draft.selected, item.label],
                                            custom: /其他/.test(item.label) ? draft.custom : draft.custom,
                                        });
                                        return;
                                    }
                                    patchDraft({
                                        selected: /其他/.test(item.label) ? [] : [item.label],
                                        custom: /其他/.test(item.label) ? draft.custom : '',
                                    });
                                }}
                            >
                                <span className="sketch-chat-composer-ask-badge">{optionLetter(optionIndex)}</span>
                                <span className="sketch-chat-composer-ask-chip-label">{item.label}</span>
                            </button>
                        );
                    })}
                </div>
            ) : null}
            {showCustom ? (
                <input
                    className="sketch-chat-composer-ask-input"
                    value={draft.custom}
                    disabled={disabled}
                    placeholder={tUi("也可以直接打字")}
                    onChange={(event) => patchDraft({
                        selected: current.mode === 'single' ? [] : draft.selected,
                        custom: normalizeAskDraft(event.target.value),
                    })}
                    onKeyDown={(event) => {
                        if (!shouldSubmitAskOnEnter(event.key, event.nativeEvent.isComposing)) return;
                        event.preventDefault();
                        goNext();
                    }}
                />
            ) : null}
            <div className="sketch-chat-composer-ask-actions">
                <button
                    type="button"
                    className="sketch-chat-composer-ask-skip"
                    disabled={disabled}
                    onClick={() => goNext(true)}
                >
                    {tUi("跳过")}</button>
                <button
                    type="button"
                    className="sketch-chat-composer-ask-next"
                    disabled={disabled}
                    onClick={() => goNext()}
                >
                    {isLast ? tUi("提交") : tUi("下一个")}
                </button>
            </div>
        </div>
    );
}

export function ChatAgentQuickReplyBar({
    content,
    isDark,
    disabled = false,
    agentPendingChoice,
    dismissed = false,
    placement = 'message',
    onQuickReply,
    onResolveChoice,
}: ChatAgentQuickReplyBarProps) {
    useUiLanguage();
    const pendingQuestions = agentPendingChoice?.questions?.filter((item) => item.question.trim()) || [];
    const questionsHaveOptions = pendingQuestions.some((item) => (item.options?.length ?? 0) > 0);
    const pendingChoices = useMemo(() => {
        if (
            !agentPendingChoice ||
            agentPendingChoice.resolvedChoiceId ||
            !onResolveChoice ||
            questionsHaveOptions
        ) {
            return null;
        }
        return agentPendingChoice.choices;
    }, [agentPendingChoice, onResolveChoice, questionsHaveOptions]);

    const contentReplies = useMemo(() => {
        if (pendingChoices?.length || pendingQuestions.length || dismissed || !onQuickReply) return [];
        return parseChatAgentQuickReplies(content);
    }, [content, dismissed, onQuickReply, pendingChoices, pendingQuestions.length]);

    const wrapClass =
        placement === 'composer'
            ? `sketch-chat-composer-ask ${isDark ? 'sketch-chat-composer-ask-dark' : ''}`
            : `sketch-chat-agent-quick-replies ${isDark ? 'sketch-chat-agent-quick-replies-dark' : ''}`;

    if (questionsHaveOptions && pendingQuestions.length && onResolveChoice && !agentPendingChoice?.resolvedChoiceId) {
        return (
            <ChatAgentAskWizard
                questions={pendingQuestions}
                isDark={isDark}
                disabled={disabled}
                onResolveChoice={onResolveChoice}
            />
        );
    }

    if (pendingQuestions.length && onResolveChoice && !agentPendingChoice?.resolvedChoiceId && !pendingChoices?.length) {
        return (
            <ChatAgentAskWizard
                questions={pendingQuestions}
                isDark={isDark}
                disabled={disabled}
                onResolveChoice={onResolveChoice}
            />
        );
    }

    if (pendingChoices?.length) {
        return (
            <div className={wrapClass}>
                {agentPendingChoice?.question ? (
                    <div className={placement === 'composer' ? 'sketch-chat-composer-ask-title' : 'sketch-chat-agent-quick-replies-question'}>
                        {agentPendingChoice.question}
                    </div>
                ) : null}
                <div className={placement === 'composer' ? 'sketch-chat-composer-ask-chips' : 'sketch-chat-agent-quick-replies-list'}>
                    {pendingChoices.map((item, optionIndex) => (
                        <button
                            key={item.id}
                            type="button"
                            className={placement === 'composer' ? 'sketch-chat-composer-ask-chip' : 'sketch-chat-agent-quick-reply-btn'}
                            disabled={disabled}
                            onClick={() => onResolveChoice?.(item.id, item.label)}
                        >
                            {placement === 'composer' ? (
                                <span className="sketch-chat-composer-ask-badge">{optionLetter(optionIndex)}</span>
                            ) : null}
                            <span className={placement === 'composer' ? 'sketch-chat-composer-ask-chip-label' : 'sketch-chat-agent-quick-reply-label'}>
                                {item.label}
                            </span>
                            {item.hint ? (
                                <span className="sketch-chat-agent-quick-reply-hint">{item.hint}</span>
                            ) : null}
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    if (!contentReplies.length) return null;

    return (
        <div className={wrapClass}>
            <div className={placement === 'composer' ? 'sketch-chat-composer-ask-chips' : 'sketch-chat-agent-quick-replies-list'}>
                {contentReplies.map((item, optionIndex) => (
                    <button
                        key={item.id}
                        type="button"
                        className={placement === 'composer' ? 'sketch-chat-composer-ask-chip' : 'sketch-chat-agent-quick-reply-btn'}
                        disabled={disabled}
                        onClick={() => onQuickReply?.(item.sendText)}
                    >
                        {placement === 'composer' ? (
                            <span className="sketch-chat-composer-ask-badge">{optionLetter(optionIndex)}</span>
                        ) : null}
                        <span className={placement === 'composer' ? 'sketch-chat-composer-ask-chip-label' : 'sketch-chat-agent-quick-reply-label'}>
                            {item.label}
                        </span>
                        {item.hint ? (
                            <span className="sketch-chat-agent-quick-reply-hint">{item.hint}</span>
                        ) : null}
                    </button>
                ))}
            </div>
        </div>
    );
}
