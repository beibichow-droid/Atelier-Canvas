/**
 * 内存诊断面板
 * 用于实时监控和诊断应用的内存占用情况
 */

import React, { useState, useEffect } from 'react';
import { memoryDiagnostics } from '../../utils/memoryDiagnostics';
import { memoryMonitor } from '../../utils/memoryMonitor';

interface MemoryStats {
    used: number;
    total: number;
    ratio: number;
    formatted: string;
}

export function MemoryDiagnosticsPanel() {
    const [memoryStats, setMemoryStats] = useState<MemoryStats | null>(null);
    const [recommendations, setRecommendations] = useState<string[]>([]);
    const [isMonitoring, setIsMonitoring] = useState(false);
    const [monitoringData, setMonitoringData] = useState<MemoryStats[]>([]);

    // 获取内存统计
    const updateMemoryStats = async () => {
        const diag = await memoryDiagnostics.runDiagnostics();
        if (diag.memoryUsage) {
            setMemoryStats(diag.memoryUsage);
            setRecommendations(diag.recommendations);
        }
    };

    // 初始化
    useEffect(() => {
        updateMemoryStats();
        const interval = setInterval(updateMemoryStats, 1000);
        return () => clearInterval(interval);
    }, []);

    // 开始监控
    const handleStartMonitoring = async () => {
        setIsMonitoring(true);
        setMonitoringData([]);
        
        const samples = await memoryDiagnostics.monitorMemoryChange(30000, 1000);
        setMonitoringData(samples.map(s => s.memoryUsage).filter((m): m is MemoryStats => m !== null));
        setIsMonitoring(false);
    };

    // 手动清理
    const handleCleanup = () => {
        memoryMonitor.manualCleanup();
        setTimeout(updateMemoryStats, 500);
    };

    // 强制 GC
    const handleForceGC = () => {
        memoryMonitor.forceGC();
        setTimeout(updateMemoryStats, 500);
    };

    // 获取内存占用的颜色
    const getMemoryColor = (ratio: number): string => {
        if (ratio < 0.3) return '#10b981'; // 绿色
        if (ratio < 0.5) return '#3b82f6'; // 蓝色
        if (ratio < 0.75) return '#f59e0b'; // 橙色
        if (ratio < 0.85) return '#ef4444'; // 红色
        return '#dc2626'; // 深红色
    };

    // 获取内存占用的状态文本
    const getMemoryStatus = (ratio: number): string => {
        if (ratio < 0.3) return '很低';
        if (ratio < 0.5) return '低';
        if (ratio < 0.75) return '中';
        if (ratio < 0.85) return '高';
        if (ratio < 0.9) return '很高';
        return '严重';
    };

    return (
        <div className="memory-diagnostics-panel" style={styles.container}>
            <div style={styles.header}>
                <h3 style={styles.title}>💾 内存诊断</h3>
                <button
                    onClick={updateMemoryStats}
                    style={styles.button}
                    title="刷新"
                >
                    🔄
                </button>
            </div>

            {/* 内存使用情况 */}
            {memoryStats && (
                <div style={styles.section}>
                    <div style={styles.sectionTitle}>内存使用</div>
                    
                    {/* 进度条 */}
                    <div style={styles.progressContainer}>
                        <div
                            style={{
                                ...styles.progressBar,
                                width: `${memoryStats.ratio * 100}%`,
                                backgroundColor: getMemoryColor(memoryStats.ratio)
                            }}
                        />
                    </div>

                    {/* 统计信息 */}
                    <div style={styles.stats}>
                        <div style={styles.statRow}>
                            <span>占用比例:</span>
                            <span style={{ color: getMemoryColor(memoryStats.ratio), fontWeight: 'bold' }}>
                                {(memoryStats.ratio * 100).toFixed(1)}%
                            </span>
                        </div>
                        <div style={styles.statRow}>
                            <span>状态:</span>
                            <span style={{ color: getMemoryColor(memoryStats.ratio), fontWeight: 'bold' }}>
                                {getMemoryStatus(memoryStats.ratio)}
                            </span>
                        </div>
                        <div style={styles.statRow}>
                            <span>使用量:</span>
                            <span>{(memoryStats.used / 1024 / 1024).toFixed(1)} MB</span>
                        </div>
                        <div style={styles.statRow}>
                            <span>限制:</span>
                            <span>{(memoryStats.total / 1024 / 1024).toFixed(1)} MB</span>
                        </div>
                    </div>
                </div>
            )}

            {/* 建议 */}
            {recommendations.length > 0 && (
                <div style={styles.section}>
                    <div style={styles.sectionTitle}>建议</div>
                    <div style={styles.recommendations}>
                        {recommendations.map((rec, idx) => (
                            <div key={idx} style={styles.recommendation}>
                                {rec}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 操作按钮 */}
            <div style={styles.section}>
                <div style={styles.sectionTitle}>操作</div>
                <div style={styles.buttonGroup}>
                    <button
                        onClick={handleCleanup}
                        style={{ ...styles.actionButton, backgroundColor: '#3b82f6' }}
                        title="清理缓存"
                    >
                        🧹 清理
                    </button>
                    <button
                        onClick={handleForceGC}
                        style={{ ...styles.actionButton, backgroundColor: '#8b5cf6' }}
                        title="强制垃圾回收"
                    >
                        ♻️ GC
                    </button>
                    <button
                        onClick={handleStartMonitoring}
                        disabled={isMonitoring}
                        style={{
                            ...styles.actionButton,
                            backgroundColor: isMonitoring ? '#9ca3af' : '#10b981'
                        }}
                        title="监控 30 秒"
                    >
                        {isMonitoring ? '⏳ 监控中...' : '📊 监控'}
                    </button>
                </div>
            </div>

            {/* 监控数据 */}
            {monitoringData.length > 0 && (
                <div style={styles.section}>
                    <div style={styles.sectionTitle}>监控结果</div>
                    <div style={styles.monitoringData}>
                        <div style={styles.statRow}>
                            <span>最小:</span>
                            <span>{(Math.min(...monitoringData.map(d => d.used)) / 1024 / 1024).toFixed(1)} MB</span>
                        </div>
                        <div style={styles.statRow}>
                            <span>最大:</span>
                            <span>{(Math.max(...monitoringData.map(d => d.used)) / 1024 / 1024).toFixed(1)} MB</span>
                        </div>
                        <div style={styles.statRow}>
                            <span>平均:</span>
                            <span>
                                {(monitoringData.reduce((a, b) => a + b.used, 0) / monitoringData.length / 1024 / 1024).toFixed(1)} MB
                            </span>
                        </div>
                        <div style={styles.statRow}>
                            <span>样本数:</span>
                            <span>{monitoringData.length}</span>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

const styles = {
    container: {
        backgroundColor: '#1f2937',
        color: '#f3f4f6',
        padding: '16px',
        borderRadius: '8px',
        fontSize: '12px',
        fontFamily: 'monospace',
        maxWidth: '400px',
        boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)'
    } as React.CSSProperties,
    header: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '12px'
    } as React.CSSProperties,
    title: {
        margin: 0,
        fontSize: '14px',
        fontWeight: 'bold'
    } as React.CSSProperties,
    button: {
        backgroundColor: 'transparent',
        border: 'none',
        color: '#f3f4f6',
        cursor: 'pointer',
        fontSize: '14px',
        padding: '4px 8px',
        borderRadius: '4px',
        transition: 'background-color 0.2s'
    } as React.CSSProperties,
    section: {
        marginBottom: '12px',
        paddingBottom: '12px',
        borderBottom: '1px solid #374151'
    } as React.CSSProperties,
    sectionTitle: {
        fontSize: '11px',
        fontWeight: 'bold',
        color: '#9ca3af',
        marginBottom: '8px',
        textTransform: 'uppercase'
    } as React.CSSProperties,
    progressContainer: {
        width: '100%',
        height: '20px',
        backgroundColor: '#374151',
        borderRadius: '4px',
        overflow: 'hidden',
        marginBottom: '8px'
    } as React.CSSProperties,
    progressBar: {
        height: '100%',
        transition: 'width 0.3s ease'
    } as React.CSSProperties,
    stats: {
        display: 'flex',
        flexDirection: 'column',
        gap: '4px'
    } as React.CSSProperties,
    statRow: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
    } as React.CSSProperties,
    recommendations: {
        display: 'flex',
        flexDirection: 'column',
        gap: '4px'
    } as React.CSSProperties,
    recommendation: {
        padding: '4px 8px',
        backgroundColor: '#374151',
        borderRadius: '4px',
        fontSize: '11px',
        lineHeight: '1.4'
    } as React.CSSProperties,
    buttonGroup: {
        display: 'flex',
        gap: '8px'
    } as React.CSSProperties,
    actionButton: {
        flex: 1,
        padding: '8px 12px',
        border: 'none',
        borderRadius: '4px',
        color: 'white',
        cursor: 'pointer',
        fontSize: '11px',
        fontWeight: 'bold',
        transition: 'opacity 0.2s',
        ':hover': {
            opacity: 0.8
        }
    } as React.CSSProperties,
    monitoringData: {
        display: 'flex',
        flexDirection: 'column',
        gap: '4px'
    } as React.CSSProperties
};
