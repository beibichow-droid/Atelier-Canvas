import React from 'react';
import { parseAskFeedbackPairs } from '../../utils/chatAgentAskEngine';

export function ChatAskAnswerMemory({
    answerText,
}: {
    answerText: string;
    isDark?: boolean;
    compact?: boolean;
}) {
    const rows = parseAskFeedbackPairs(answerText);
    const fallback = String(answerText || '').trim();
    if (!rows.length && !fallback) return null;
    const items = rows.length ? rows : [{ question: '', answer: fallback }];
    return (
        <div className="sketch-chat-ask-memory">
            {items.map((row, rowIndex) => (
                <div key={`${row.question}-${rowIndex}`} className="sketch-chat-ask-memory-row">
                    {row.question ? <div>Q: {row.question}</div> : null}
                    <div>A: {row.answer.replace(/\s+/g, ' ').trim()}</div>
                </div>
            ))}
        </div>
    );
}
