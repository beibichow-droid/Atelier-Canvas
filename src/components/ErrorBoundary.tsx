/**
 * ErrorBoundary - 错误边界组件
 * 捕获React组件树中的错误，防止整个应用白屏
 *
 * 升级（抗崩溃）：
 *  - 进入错误态后启动 5 秒倒计时，自动 reload 一次（与 rendererWatchdog 共用风暴防护）
 *  - sessionStorage 计数：60 秒窗口内自动恢复 ≥ 2 次则停掉自动恢复，避免崩溃环
 *  - 用户主动点"尝试恢复"或"重新加载"时清掉计数，给一次干净的重启机会
 */

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { safeReload } from '../utils/safeReload';
import { tUi } from '../i18n/uiLanguage';

interface Props {
    children: ReactNode;
}

interface State {
    hasError: boolean;
    error: Error | null;
    errorInfo: ErrorInfo | null;
    autoReloadInSec: number | null; // 倒计时秒数，null = 已关闭
}

const RELOAD_COUNT_KEY = 'qiaodoumayi.watchdog.reloadCount';
const RELOAD_FIRST_AT_KEY = 'qiaodoumayi.watchdog.reloadFirstAt';
const RELOAD_REASON_KEY = 'qiaodoumayi.watchdog.lastReason';
const RELOAD_WINDOW_MS = 60_000;
const MAX_AUTO_RELOADS = 2;
const AUTO_RELOAD_DELAY_SEC = 5;

function bumpReloadStats(reason: string): boolean {
    try {
        const now = Date.now();
        const prevCount = parseInt(sessionStorage.getItem(RELOAD_COUNT_KEY) || '0', 10) || 0;
        const prevFirstAt = parseInt(sessionStorage.getItem(RELOAD_FIRST_AT_KEY) || '0', 10) || 0;
        if (prevFirstAt > 0 && now - prevFirstAt > RELOAD_WINDOW_MS) {
            sessionStorage.setItem(RELOAD_COUNT_KEY, '1');
            sessionStorage.setItem(RELOAD_FIRST_AT_KEY, String(now));
            sessionStorage.setItem(RELOAD_REASON_KEY, reason);
            return true;
        }
        const next = prevCount + 1;
        if (next > MAX_AUTO_RELOADS) return false;
        sessionStorage.setItem(RELOAD_COUNT_KEY, String(next));
        if (prevFirstAt === 0) sessionStorage.setItem(RELOAD_FIRST_AT_KEY, String(now));
        sessionStorage.setItem(RELOAD_REASON_KEY, reason);
        return true;
    } catch {
        return true;
    }
}

function clearReloadStats() {
    try {
        sessionStorage.removeItem(RELOAD_COUNT_KEY);
        sessionStorage.removeItem(RELOAD_FIRST_AT_KEY);
        sessionStorage.removeItem(RELOAD_REASON_KEY);
    } catch { /* noop */ }
}

export class ErrorBoundary extends Component<Props, State> {
    private countdownTimer: number | null = null;

    constructor(props: Props) {
        super(props);
        this.state = {
            hasError: false,
            error: null,
            errorInfo: null,
            autoReloadInSec: null,
        };
    }

    static getDerivedStateFromError(_error: Error): Partial<State> {
        return { hasError: true };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error('[ErrorBoundary] Caught error:', error, errorInfo);
        const allowed = bumpReloadStats(`react_error:${error?.message || 'unknown'}`);
        this.setState({
            error,
            errorInfo,
            autoReloadInSec: allowed ? AUTO_RELOAD_DELAY_SEC : null,
        }, () => {
            if (allowed) this.startCountdown();
        });
    }

    componentWillUnmount() {
        this.clearCountdown();
    }

    private startCountdown() {
        this.clearCountdown();
        this.countdownTimer = window.setInterval(() => {
            this.setState((prev) => {
                if (prev.autoReloadInSec === null) return null;
                const next = prev.autoReloadInSec - 1;
                if (next <= 0) {
                    this.clearCountdown();
                    safeReload('react_error_auto_reload');
                    return { autoReloadInSec: 0 };
                }
                return { autoReloadInSec: next };
            });
        }, 1000);
    }

    private clearCountdown() {
        if (this.countdownTimer !== null) {
            clearInterval(this.countdownTimer);
            this.countdownTimer = null;
        }
    }

    handleReload = () => {
        this.clearCountdown();
        clearReloadStats();
        safeReload('react_error_manual_reload');
    };

    handleReset = () => {
        this.clearCountdown();
        clearReloadStats();
        this.setState({
            hasError: false,
            error: null,
            errorInfo: null,
            autoReloadInSec: null,
        });
    };

    handleCancelAutoReload = () => {
        this.clearCountdown();
        this.setState({ autoReloadInSec: null });
    };

    render() {
        if (this.state.hasError) {
            const { autoReloadInSec } = this.state;
            return (
                <div className="w-full h-screen flex items-center justify-center bg-zinc-900 text-white">
                    <div className="max-w-2xl p-8 bg-zinc-800 rounded-lg border border-zinc-700">
                        <div className="flex items-center gap-3 mb-4">
                            <svg className="w-8 h-8 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            <h1 className="text-2xl font-bold">{tUi('应用出现错误')}</h1>
                        </div>

                        <p className="text-zinc-300 mb-4">
                            {tUi('应用遇到了一个意外错误。')}
                            {autoReloadInSec !== null && autoReloadInSec > 0 && (
                                <> {tUi('将在')} <span className="text-blue-400 font-semibold">{autoReloadInSec}</span> {tUi('秒后自动重新加载，您也可以手动操作。')}</>
                            )}
                            {autoReloadInSec === null && (
                                <> {tUi('已暂停自动恢复（防止崩溃循环），请手动选择操作。')}</>
                            )}
                        </p>

                        {this.state.error && (
                            <details className="mb-4 p-4 bg-zinc-900 rounded border border-zinc-700">
                                <summary className="cursor-pointer text-sm font-medium mb-2">
                                    {tUi('错误详情')}
                                </summary>
                                <div className="text-xs text-red-400 font-mono whitespace-pre-wrap">
                                    {this.state.error.toString()}
                                    {this.state.errorInfo && (
                                        <div className="mt-2 text-zinc-400">
                                            {this.state.errorInfo.componentStack}
                                        </div>
                                    )}
                                </div>
                            </details>
                        )}

                        <div className="flex gap-3 flex-wrap">
                            <button
                                onClick={this.handleReload}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded transition-colors"
                            >
                                {tUi('重新加载页面')}
                            </button>
                            <button
                                onClick={this.handleReset}
                                className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
                            >
                                {tUi('尝试恢复')}
                            </button>
                            {autoReloadInSec !== null && autoReloadInSec > 0 && (
                                <button
                                    onClick={this.handleCancelAutoReload}
                                    className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
                                >
                                    {tUi('取消自动重启')}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
