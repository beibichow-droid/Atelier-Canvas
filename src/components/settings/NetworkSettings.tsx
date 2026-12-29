import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { hasRustProxyFetchBackend } from '../../utils/tauriProxy';
import { apiConfigManager } from '../../config/api.manager';
import { subscribePlatformAuth } from '../../utils/platformEndpointState';
import { NetworkDiagnosticPanel } from './NetworkDiagnosticPanel';
import { diagnosticOrigin } from './networkDiagnostics';
import { SettingsFieldDropdown } from './SettingsFieldDropdown';
import './networkSettings.css';

type HttpMode = 'auto' | 'http1.1' | 'http1.0';
const modes = { auto: 'HTTP/2（自动协商）', 'http1.1': 'HTTP/1.1', 'http1.0': 'HTTP/1.0' } as const;
const getOrigin = () => diagnosticOrigin(apiConfigManager.getGlobalBaseUrl());

export function NetworkSettings({ agentModel, agentGroup }: { agentModel: string; agentGroup: string }) {
    useUiLanguage();
    const supported = hasRustProxyFetchBackend();
    const origin = useSyncExternalStore(subscribePlatformAuth, getOrigin, () => undefined);
    const [mode, setMode] = useState<HttpMode>();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!supported) return;
        let active = true;
        invoke<HttpMode>('get_http_mode').then(
            value => { if (active) setMode(value); },
            () => { if (active) setError('读取网络设置失败，请重新打开设置并确认已运行新版桌面端。'); },
        );
        return () => { active = false; };
    }, [supported]);

    const choose = async (next: HttpMode) => {
        setSaving(true);
        setError('');
        try {
            await invoke('set_http_mode', { mode: next });
            setMode(next);
        } catch {
            setError('保存失败，请重试。');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="network-settings">
            <section className="network-card">
                <div className="network-card-head">
                    <div className="network-copy">
                        <h4>{tUi('HTTP 兼容模式')}</h4>
                        <p>{tUi('默认优先使用 HTTP/2。使用代理或 VPN 时若遇到连接中断，可切换到 HTTP/1.1，旧代理可尝试 HTTP/1.0。')}</p>
                    </div>
                    {supported && <SettingsFieldDropdown className="network-picker">
                        {(open, setOpen) => <>
                            <button type="button" className="network-button network-trigger" disabled={!mode || saving}
                                aria-label={tUi('HTTP 兼容模式')} aria-haspopup="menu" aria-expanded={open}
                                onClick={() => setOpen(!open)}>
                                <span>{mode ? tUi(modes[mode]) : '—'}</span><ChevronDown size={14} />
                            </button>
                            {open && <div className="network-menu" role="menu" aria-label={tUi('HTTP 兼容模式')}
                                onKeyDown={event => {
                                    const items = Array.from(event.currentTarget.querySelectorAll('button'));
                                    const index = items.indexOf(document.activeElement as HTMLButtonElement);
                                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                                    event.preventDefault();
                                    items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
                                }}>
                                {(Object.keys(modes) as HttpMode[]).map(value => <button key={value} type="button"
                                    role="menuitemradio" aria-checked={mode === value} autoFocus={mode === value}
                                    onClick={event => {
                                        event.currentTarget.closest('.network-picker')?.querySelector<HTMLButtonElement>('.network-trigger')?.focus();
                                        setOpen(false);
                                        if (value !== mode) void choose(value);
                                    }}>
                                    <span>{tUi(modes[value])}</span>{mode === value && <Check size={14} />}
                                </button>)}
                            </div>}
                        </>}
                    </SettingsFieldDropdown>}
                </div>
                <p className="network-note">{supported ? tUi('适用于画布桌面端内置的 API 转发和素材传输。切换后对新请求生效，重启后保留。')
                    : tUi('请在画布 Windows 桌面版中切换 HTTP 协议。')}</p>
                {error && <p className="network-note" role="alert">{tUi(error)}</p>}
            </section>
            {supported && <NetworkDiagnosticPanel key={JSON.stringify([origin, mode, agentModel, agentGroup])} agentModel={agentModel} agentGroup={agentGroup} origin={origin} mode={mode ? tUi(modes[mode]) : '—'} disabled={!mode || saving} />}
        </div>
    );
}
