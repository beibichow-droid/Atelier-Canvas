import { memo, useEffect, useRef } from 'react';
import './localSkillCodeView.css';

export type LocalSkillCodeLine = { text: string; number?: number; kind?: 'added' | 'removed' | 'context' };
const TOKENS = /(\/\/.*$|^\s*#[^\n]*$|\/\*.*?\*\/|<!--.*?-->)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:const|let|var|function|return|if|else|for|while|class|import|from|export|default|async|await|new|true|false|null|undefined|interface|type|def|self|pub|fn|use|struct)\b)|\b(\d+(?:\.\d+)?)\b|(<\/?[\w-]+|\$[\w]+)/g;

function Highlight({ text }: { text: string }) {
    const pieces = [];
    let from = 0;
    for (const match of text.matchAll(TOKENS)) {
        if (match.index! > from) pieces.push(text.slice(from, match.index));
        const kind = match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'keyword' : match[4] ? 'number' : 'tag';
        pieces.push(<span className={`local-code-token-${kind}`} key={match.index}>{match[0]}</span>);
        from = match.index! + match[0].length;
    }
    pieces.push(text.slice(from));
    return <>{pieces}</>;
}

export const LocalSkillCodeView = memo(function LocalSkillCodeView({ content, lines, wrap = false, label = '代码', compact = false, followOutput = false }: {
    content?: string; lines?: LocalSkillCodeLine[]; wrap?: boolean; label?: string; compact?: boolean; followOutput?: boolean;
}) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const followBottom = useRef(true);
    useEffect(() => {
        if (!followOutput || !followBottom.current) return;
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [content, followOutput]);
    const rows = lines || (content || '').split('\n').map((text, i) => ({ text, number: i + 1 }));
    return <div ref={scrollRef} onScroll={event => { const el = event.currentTarget; followBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 36; }} className={`local-skill-code-view${wrap ? ' is-wrapped' : ''}${compact ? ' is-compact' : ''}`} role="region" aria-label={label} tabIndex={0}>
        <pre>{rows.map((line: LocalSkillCodeLine, i) => <div className={`local-skill-code-line${line.kind ? ` is-${line.kind}` : ''}`} key={i}>
            <span className="local-skill-code-line-number" aria-hidden>{line.number ?? ''}</span>
            {lines ? <span className="local-skill-code-line-sign" aria-hidden>{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span> : null}
            <code><Highlight text={line.text || ' '} /></code>
        </div>)}</pre>
    </div>;
});
