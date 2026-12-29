import React, { useEffect, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { ChatSessionMode } from '../../types';

const GREETING_BY_MODE: Record<ChatSessionMode, string> = {
    normal: 'Hi，今天一起创作点什么？',
    skill: 'Hi，今天一起做一个 Skill？',
    agent: 'Hi，今天一起创作点什么？',
    'local-skill': 'Hi，今天一起创作点什么？',
};

const SUBTITLE_BY_MODE: Record<ChatSessionMode, string> = {
    normal: '自由对话、润色提示词，或用 @ 引用画布素材',
    skill: '把高频创作套路沉淀为可复用的 Skill 指令',
    agent: '自动规划步骤、调用 / 技能并直接操作画布',
    'local-skill': '基于本机工作区读写素材与编写技能',
};
const TYPE_MS = 72;

interface ChatEmptyGreetingProps {
    isDark: boolean;
    /** 新对话 / 切换空会话时重置打字机 */
    resetKey: string;
    mode?: ChatSessionMode;
}

export const ChatEmptyGreeting: React.FC<ChatEmptyGreetingProps> = ({
    isDark,
    resetKey,
    mode = 'normal',
}) => {
    useUiLanguage();
    const greeting = tUi(GREETING_BY_MODE[mode] || GREETING_BY_MODE.normal);
    const subtitle = tUi(SUBTITLE_BY_MODE[mode] || SUBTITLE_BY_MODE.normal);
    const [typed, setTyped] = useState('');
    const [done, setDone] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let index = 0;
        setTyped('');
        setDone(false);

        const tick = () => {
            if (cancelled) return;
            index += 1;
            setTyped(greeting.slice(0, index));
            if (index >= greeting.length) {
                setDone(true);
                return;
            }
            window.setTimeout(tick, TYPE_MS);
        };

        const startId = window.setTimeout(tick, 180);
        return () => {
            cancelled = true;
            window.clearTimeout(startId);
        };
    }, [resetKey, greeting]);

    return (
        <div className={`sketch-chat-empty-greeting ${isDark ? 'sketch-chat-empty-greeting-dark' : ''}`}>
            <p className="sketch-chat-empty-greeting-text" aria-live="polite">
                <span>{typed}</span>
                <span
                    className={`sketch-chat-empty-greeting-caret ${done ? 'sketch-chat-empty-greeting-caret--done' : ''}`}
                    aria-hidden
                />
            </p>
            <p className="sketch-chat-empty-greeting-sub">{subtitle}</p>
        </div>
    );
};
