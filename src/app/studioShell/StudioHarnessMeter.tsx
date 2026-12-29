import { Database, Gauge } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useHarnessNow } from './StudioHarnessElapsed';
import { formatHarnessDuration, formatHarnessPercent, formatHarnessTokens, harnessMeterFacts, harnessSessionFacts, type HarnessUsageLedger } from './studioHarnessProgress';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Panel = 'stats' | 'tokens' | 'context';
export function HarnessTokenBreakdown({ ledger }: { ledger?: HarnessUsageLedger | null }) {
    useUiLanguage();
    if (!ledger) return <p>{tUi("接口尚未返回用量。")}</p>;
    return <>
        <Row label={ledger.cacheReported === false ? tUi("输入（未缓存或未单列）") : tUi("未缓存输入")} value={`${ledger.uncachedInput.toLocaleString()} tok`} />
        <Row label={tUi("缓存读取")} value={ledger.cacheReported === false ? (ledger.cacheRead ? `${ledger.cacheRead.toLocaleString()} tok（已回报部分）` : '接口未回报') : `${ledger.cacheRead.toLocaleString()} tok`} />
        {!!ledger.cacheWrite && <Row label={tUi("缓存写入")} value={`${ledger.cacheWrite.toLocaleString()} tok`} />}
        <Row label={tUi("输出")} value={`${ledger.output.toLocaleString()} tok`} />
        {!!ledger.reasoning && <Row label={tUi("输出中推理")} value={`${ledger.reasoning.toLocaleString()} tok`} />}
    </>;
}

export function StudioHarnessMeter({ message, messages, sending = false, mode = 'detailed' }: {
    message?: StudioHomeLocalSkillMessage;
    messages?: readonly StudioHomeLocalSkillMessage[];
    sending?: boolean;
    mode?: 'compact' | 'detailed';
}) {
    useUiLanguage();
    const [panel, setPanel] = useState<Panel | null>(null);
    const root = useRef<HTMLDivElement>(null);
    // Only the stats panel shows live durations; the collapsed meter re-renders on data changes alone.
    const now = useHarnessNow(sending && panel === 'stats');
    useEffect(() => {
        if (!panel) return;
        const dismiss = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setPanel(null); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPanel(null); };
        document.addEventListener('mousedown', dismiss);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('mousedown', dismiss); document.removeEventListener('keydown', escape); };
    }, [panel]);
    const facts = useMemo(() => messages ? harnessSessionFacts(messages, now) : message ? harnessMeterFacts(message, now) : null, [messages, message, now]);
    if (!facts) return null;
    const rounds = Math.max(facts.rounds, sending ? 1 : 0);
    const toggle = (next: Panel) => setPanel(current => current === next ? null : next);
    const ratio = facts.ratio ?? null;
    const circumference = 2 * Math.PI * 7;
    return <div ref={root} className="harness-meter" data-performance-mode={mode}>
        <button type="button" aria-label={tUi("会话统计")} aria-expanded={panel === 'stats'} onClick={() => toggle('stats')}>
            <Gauge size={13} />{mode === 'detailed' ? tUi("{0} 轮 {1} 步", rounds, facts.steps) : ''}{facts.durations.tps ? `${mode === 'detailed' ? ' · ' : ''}${facts.durations.tps} tok/s` : ''}
        </button>
        <button type="button" aria-label={tUi("Token 用量")} aria-expanded={panel === 'tokens'} onClick={() => toggle('tokens')}>
            <Database size={13} />{mode === 'detailed' ? (facts.total > 0 ? `${formatHarnessTokens(facts.total)} tok · ` : tUi("用量 · ")) : ''}
            {facts.hit !== null ? tUi("缓存命中 {0}", formatHarnessPercent(facts.hit)) : tUi("缓存未回报")}
        </button>
        <button type="button" aria-label={tUi("上下文窗口")} className="harness-meter__ring" aria-expanded={panel === 'context'} onClick={() => toggle('context')}>
            {ratio !== null ? <><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" /><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${circumference * Math.min(1, ratio)} ${circumference}`} transform="rotate(-90 9 9)" /></svg>{facts.estimated ? '~' : ''}{formatHarnessPercent(ratio)}</> : tUi("窗口未声明")}
        </button>
        {panel === 'stats' && <div className="harness-meter__panel" role="dialog" aria-label={tUi("会话统计详情")}>
            <strong>{tUi("会话统计")}</strong>
            <Row label={tUi("轮次 / 模型步骤")} value={`${rounds} / ${facts.steps}`} />
            <Row label={tUi("模型用时")} value={formatHarnessDuration(facts.durations.modelMs)} />
            <Row label={tUi("工具调用用时")} value={formatHarnessDuration(facts.durations.toolMs)} />
            <Row label={tUi("首 token 平均 (TTFT)")} value={facts.durations.ttftMs === null ? '未记录' : formatHarnessDuration(facts.durations.ttftMs)} />
            <Row label={tUi("输出速度 (TPS)")} value={facts.durations.tps ? `${facts.durations.tps} tok/s` : '未记录'} />
        </div>}
        {panel === 'tokens' && <div className="harness-meter__panel" role="dialog" aria-label={tUi("会话累计 Token 用量")}>
            <div className="harness-meter__headline"><strong>{facts.usageIncomplete ? tUi("会话已回报用量") : tUi("会话累计用量")}</strong><b>{facts.total.toLocaleString()} tok</b></div>
            <Row label={tUi("缓存命中")} value={facts.hit === null ? '接口未回报' : formatHarnessPercent(facts.hit)} />
            <HarnessTokenBreakdown ledger={facts.ledger} />
            <p>{facts.usageIncomplete ? tUi("部分调用未返回用量，这里仅累计已回报数据。") : tUi("累计当前对话各次调用的实际用量，重新打开对话后保留。")}</p>
        </div>}
        {panel === 'context' && <div className="harness-meter__panel" role="dialog" aria-label={tUi("上下文已用")}>
            <div className="harness-meter__headline"><strong>{tUi("上下文已用 ")}{ratio === null ? '' : formatHarnessPercent(ratio)}</strong><b>{facts.windowTokens ? `${facts.estimated ? '~' : ''}${formatHarnessTokens(facts.pressure || 0)} / ${formatHarnessTokens(facts.windowTokens)}` : tUi("模型未声明窗口")}</b></div>
            {ratio !== null && <div className="harness-meter__bar"><span style={{ width: formatHarnessPercent(Math.min(1, ratio)) }} /></div>}
            <Row label={tUi("系统提示词")} value={facts.parts ? `~${formatHarnessTokens(facts.parts.system)}` : '未记录'} />
            <Row label={tUi("工具定义")} value={facts.parts ? `~${formatHarnessTokens(facts.parts.tools)}` : '未记录'} />
            <Row label={tUi("对话消息")} value={facts.parts ? `~${formatHarnessTokens(facts.parts.messages)}` : '未记录'} />
            <p>{tUi("构成按字符估算，含工具参数，不等于计费用量。窗口容量可在对话设置中校正。")}</p>
        </div>}
    </div>;
}

function Row({ label, value }: { label: string; value: string }) {
    useUiLanguage(); return <div className="harness-meter__row"><span>{label}</span><b>{value}</b></div>; }
