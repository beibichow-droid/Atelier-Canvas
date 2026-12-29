import { useEffect, useRef, useState } from 'react';
import { Activity, Check, ChevronDown, CircleAlert, Copy, Loader2, Minus } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { createNetworkChecks, runNetworkCheck, type CheckResult } from './networkDiagnostics';

type Row = { section: string; label: string; target: string; result?: CheckResult };

export function NetworkDiagnosticPanel({ origin, mode, disabled, agentModel, agentGroup }: { origin?: string; mode: string; disabled: boolean; agentModel: string; agentGroup: string }) {
    const [rows, setRows] = useState<Row[]>([]);
    const [running, setRunning] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [copyMessage, setCopyMessage] = useState('');
    const [started, setStarted] = useState('');
    const generation = useRef(0);
    useEffect(() => () => { generation.current++; }, []);

    const run = async () => {
        if (!origin || running) return;
        const token = ++generation.current;
        const checks = createNetworkChecks(origin, agentModel, agentGroup);
        if (!checks.length) return;
        setRows(checks.map(({ section, label, target }) => ({ section, label, target })));
        setRunning(true);
        setExpanded(false);
        setCopyMessage('');
        setStarted(new Date().toLocaleString());
        let next = 0;
        const worker = async () => {
            while (token === generation.current && next < checks.length) {
                const index = next++;
                const result = await runNetworkCheck(checks[index]);
                if (token === generation.current) setRows(prev => prev.map((row, i) => i === index ? { ...row, result } : row));
            }
        };
        await Promise.all(Array.from({ length: Math.min(4, checks.length) }, worker));
        if (token === generation.current) setRunning(false);
    };
    const count = rows.filter(row => row.result?.state === 'ok').length;
    const omitted = rows.filter(row => row.result?.state === 'skipped').length;
    const errors = rows.filter(row => row.result?.state === 'failed').length;
    const log = [`${started} · ${origin} · ${mode}`, ...rows.map(({ section, label, target, result }) =>
        `${tUi(section)} / ${tUi(label)} | ${result?.target || target} | ${result?.state ?? '…'} | ${result?.detail ?? '…'} | ${result?.ms ?? '–'} ms`)].join('\n');
    return <section className="network-card" aria-label={tUi('网络检测')}>
        <div className="network-card-head">
            <div className="network-copy">
                <h4>{tUi('网络检测')}</h4>
                <p>{origin ? tUi('检测 {0} 的默认接口、渠道密钥和当前功能模型。仅读取目录与服务状态。', new URL(origin).host)
                    : tUi('请先配置 HTTPS 接口或本机 API 地址。')}</p>
            </div>
            <button type="button" className="network-button" onClick={() => void run()} disabled={disabled || running || !origin}>
                {running ? <Loader2 size={14} className="animate-spin" /> : <Activity size={14} />}
                {tUi(running ? '检测中' : rows.length ? '重新检测' : '运行检测')}
            </button>
        </div>
        {!!rows.length && <>
            {[...new Set(rows.map(row => row.section))].map(section => <details className="network-check-group" key={section} open>
                <summary>{tUi(section)} <span>({rows.filter(row => row.section === section).length})</span></summary>
                <ul className="network-checks" aria-label={tUi(section)} aria-busy={running}>
                {rows.filter(row => row.section === section).map(({ label, result }) => {
                    const Icon = !result ? Loader2 : result.state === 'ok' ? Check : result.state === 'failed' ? CircleAlert : Minus;
                    return <li key={label} data-state={result?.state ?? 'pending'}>
                        <Icon size={15} aria-hidden="true" className={result ? '' : 'animate-spin'} />
                        <span>{tUi(label)}</span>
                        <span className="network-detail">{result?.detail ?? tUi('检测中')}</span>
                        <span className="network-time">{result?.ms == null ? '—' : `${result.ms} ms`}</span>
                    </li>;
                })}
                </ul>
            </details>)}
            <div className="network-footer">
                <span role="status">{running ? tUi('检测中') : [tUi('{0} / {1} 项通过', count, rows.length), errors ? tUi('{0} 项失败', errors) : '', omitted ? tUi('{0} 项未验证', omitted) : ''].filter(Boolean).join(' · ')}</span>
                <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    {tUi(expanded ? '收起日志' : '查看日志')}<ChevronDown size={13} className={expanded ? 'rotate-180' : ''} />
                </button>
            </div>
            {expanded && <div className="network-log">
                <pre>{log}</pre>
                <button type="button" onClick={async () => {
                    try { await navigator.clipboard.writeText(log); setCopyMessage('已复制'); }
                    catch { setCopyMessage('请选中日志复制'); }
                }}><Copy size={13} />{tUi(copyMessage || '复制日志')}</button>
            </div>}
        </>}
    </section>;
}
