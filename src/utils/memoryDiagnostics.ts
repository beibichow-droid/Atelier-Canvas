/**
 * 内存诊断工具
 * 用于快速诊断应用的内存占用情况
 */

export interface MemoryDiagnostics {
    timestamp: number;
    memoryUsage: {
        used: number;
        total: number;
        ratio: number;
        formatted: string;
    } | null;
    performanceConfig: any;
    optimizationStats: any;
    recommendations: string[];
}

class MemoryDiagnosticsManager {
    /**
     * 运行完整诊断
     */
    async runDiagnostics(): Promise<MemoryDiagnostics> {
        const diagnostics: MemoryDiagnostics = {
            timestamp: Date.now(),
            memoryUsage: this.getMemoryUsage(),
            performanceConfig: this.getPerformanceConfig(),
            optimizationStats: this.getOptimizationStats(),
            recommendations: []
        };

        // 生成建议
        diagnostics.recommendations = this.generateRecommendations(diagnostics);

        return diagnostics;
    }

    /**
     * 获取内存使用情况
     */
    private getMemoryUsage() {
        try {
            const memory = (performance as any).memory;
            if (!memory) return null;

            const usedMemory = memory.usedJSHeapSize;
            const totalMemory = memory.jsHeapSizeLimit;
            const usageRatio = usedMemory / totalMemory;

            return {
                used: usedMemory,
                total: totalMemory,
                ratio: usageRatio,
                formatted: `${(usedMemory / 1024 / 1024).toFixed(1)}MB / ${(totalMemory / 1024 / 1024).toFixed(1)}MB (${(usageRatio * 100).toFixed(1)}%)`
            };
        } catch {
            return null;
        }
    }

    /**
     * 获取性能配置
     */
    private getPerformanceConfig() {
        try {
            return (window as any).performanceConfig?.get?.();
        } catch {
            return null;
        }
    }

    /**
     * 获取优化统计
     */
    private getOptimizationStats() {
        try {
            return {
                performanceOptimization: (window as any).performanceOptimizationManager?.getStats?.(),
                finalOptimization: (window as any).finalOptimizationManager?.getStats?.(),
                memoryMonitor: (window as any).memoryMonitor?.getMemoryUsage?.()
            };
        } catch {
            return null;
        }
    }

    /**
     * 生成建议
     */
    private generateRecommendations(diagnostics: MemoryDiagnostics): string[] {
        const recommendations: string[] = [];
        const memory = diagnostics.memoryUsage;

        if (!memory) {
            recommendations.push('⚠️ 无法获取内存信息，请在 Chrome 中运行');
            return recommendations;
        }

        // 内存占用分析
        if (memory.ratio < 0.3) {
            recommendations.push('✅ 内存占用很低，应用运行良好');
        } else if (memory.ratio < 0.5) {
            recommendations.push('✅ 内存占用正常');
        } else if (memory.ratio < 0.75) {
            recommendations.push('⚠️ 内存占用较高，建议监控');
        } else if (memory.ratio < 0.85) {
            recommendations.push('🔴 内存占用很高，建议清理缓存');
            recommendations.push('💡 尝试: window.memoryMonitor.manualCleanup()');
        } else {
            recommendations.push('🔴 内存占用严重，立即清理');
            recommendations.push('💡 尝试: window.memoryMonitor.forceGC()');
        }

        // 性能配置分析
        const config = diagnostics.performanceConfig;
        if (config) {
            if (!config.enableConnectionAnimations) {
                recommendations.push('💡 连接线动画已禁用（性能优化）');
            }
            if (!config.enableImageThumbnails) {
                recommendations.push('💡 图片缩略图已禁用（性能优化）');
            }
        }

        // 优化统计分析
        const stats = diagnostics.optimizationStats;
        if (stats?.performanceOptimization?.nodeRender?.isFrozen) {
            recommendations.push('⚠️ 节点渲染已冻结（网络繁忙）');
        }

        return recommendations;
    }

    /**
     * 打印诊断报告
     */
    printReport(diagnostics: MemoryDiagnostics): void {
        console.group('📊 内存诊断报告');
        
        console.log('⏰ 时间:', new Date(diagnostics.timestamp).toLocaleString());
        
        if (diagnostics.memoryUsage) {
            console.log('💾 内存使用:', diagnostics.memoryUsage.formatted);
        } else {
            console.log('💾 内存使用: 无法获取');
        }

        if (diagnostics.performanceConfig) {
            console.log('⚙️ 性能配置:', diagnostics.performanceConfig);
        }

        if (diagnostics.optimizationStats) {
            console.log('📈 优化统计:', diagnostics.optimizationStats);
        }

        console.log('💡 建议:');
        diagnostics.recommendations.forEach(rec => {
            console.log('  ' + rec);
        });

        console.groupEnd();
    }

    /**
     * 导出诊断报告为 JSON
     */
    exportAsJSON(diagnostics: MemoryDiagnostics): string {
        return JSON.stringify(diagnostics, null, 2);
    }

    /**
     * 导出诊断报告为 CSV
     */
    exportAsCSV(diagnostics: MemoryDiagnostics): string {
        const lines: string[] = [];
        
        lines.push('时间,内存占用(MB),内存限制(MB),占用比例(%)');
        
        if (diagnostics.memoryUsage) {
            const { used, total, ratio } = diagnostics.memoryUsage;
            lines.push(
                `${new Date(diagnostics.timestamp).toISOString()},${(used / 1024 / 1024).toFixed(1)},${(total / 1024 / 1024).toFixed(1)},${(ratio * 100).toFixed(1)}`
            );
        }

        return lines.join('\n');
    }

    /**
     * 比较两个诊断报告
     */
    compare(before: MemoryDiagnostics, after: MemoryDiagnostics): {
        memoryChange: number;
        ratioChange: number;
        improved: boolean;
    } | null {
        if (!before.memoryUsage || !after.memoryUsage) {
            return null;
        }

        const memoryChange = after.memoryUsage.used - before.memoryUsage.used;
        const ratioChange = after.memoryUsage.ratio - before.memoryUsage.ratio;
        const improved = memoryChange < 0;

        return {
            memoryChange,
            ratioChange,
            improved
        };
    }

    /**
     * 监控内存变化
     */
    async monitorMemoryChange(
        duration: number = 10000,
        interval: number = 1000
    ): Promise<MemoryDiagnostics[]> {
        const samples: MemoryDiagnostics[] = [];
        const startTime = Date.now();

        while (Date.now() - startTime < duration) {
            const diagnostics = await this.runDiagnostics();
            samples.push(diagnostics);
            
            await new Promise(resolve => setTimeout(resolve, interval));
        }

        return samples;
    }

    /**
     * 分析内存趋势
     */
    analyzeTrend(samples: MemoryDiagnostics[]): {
        minMemory: number;
        maxMemory: number;
        avgMemory: number;
        trend: 'increasing' | 'decreasing' | 'stable';
    } | null {
        if (samples.length === 0) return null;

        const memories = samples
            .map(s => s.memoryUsage?.used)
            .filter((m): m is number => m !== undefined);

        if (memories.length === 0) return null;

        const minMemory = Math.min(...memories);
        const maxMemory = Math.max(...memories);
        const avgMemory = memories.reduce((a, b) => a + b, 0) / memories.length;

        // 判断趋势
        const firstHalf = memories.slice(0, Math.floor(memories.length / 2));
        const secondHalf = memories.slice(Math.floor(memories.length / 2));
        const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
        const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;

        let trend: 'increasing' | 'decreasing' | 'stable' = 'stable';
        if (secondAvg > firstAvg * 1.05) {
            trend = 'increasing';
        } else if (secondAvg < firstAvg * 0.95) {
            trend = 'decreasing';
        }

        return {
            minMemory,
            maxMemory,
            avgMemory,
            trend
        };
    }
}

// 导出单例
export const memoryDiagnostics = new MemoryDiagnosticsManager();

// 暴露到全局
if (typeof window !== 'undefined') {
    (window as any).memoryDiagnostics = memoryDiagnostics;
    console.log('[MemoryDiagnostics] Exposed to window.memoryDiagnostics');
}
