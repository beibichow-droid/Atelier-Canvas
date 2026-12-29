/**
 * MemoryBypass - 内存限制绕过工具
 * 
 * 突破 V8 4GB 限制的实用工具集：
 * 1. 自动检测内存使用情况
 * 2. 智能选择处理方式（JavaScript vs Rust）
 * 3. 提供内存使用建议
 * 4. 集成到现有代码中
 */

import { processLargeData, getSystemMemoryInfo as getSystemMemoryInfoFromProcessor, getJSHeapMemory, formatMemorySize, shouldUseRustBackend } from './largeDataProcessor';

// 重新导出 getSystemMemoryInfo，方便其他模块使用
export { getSystemMemoryInfoFromProcessor as getSystemMemoryInfo };

/**
 * 内存使用状态
 */
export interface MemoryStatus {
    jsHeapUsed: number;
    jsHeapLimit: number;
    jsHeapUsagePercent: number;
    systemTotalGB: number;
    shouldUseRust: boolean;
    recommendation: string;
}

/**
 * 获取完整的内存状态
 */
export async function getMemoryStatus(): Promise<MemoryStatus> {
    const jsMemory = getJSHeapMemory();
    const systemInfo = await getSystemMemoryInfoFromProcessor();
    
    const jsHeapUsed = jsMemory?.used || 0;
    const jsHeapLimit = jsMemory?.limit || 0;
    const jsHeapUsagePercent = jsMemory?.usagePercent || 0;
    
    // 如果 JavaScript 堆使用超过 70%，建议使用 Rust 后端
    const shouldUseRust = jsHeapUsagePercent > 70;
    
    let recommendation = '';
    if (jsHeapUsagePercent > 90) {
        recommendation = '🔴 内存使用率极高！强烈建议使用 Rust 后端处理大数据';
    } else if (jsHeapUsagePercent > 75) {
        recommendation = '🟡 内存使用率较高，建议使用 Rust 后端处理大数据';
    } else if (jsHeapUsagePercent > 50) {
        recommendation = '🟢 内存使用正常，可以继续使用 JavaScript 处理';
    } else {
        recommendation = '✅ 内存使用率很低，可以正常使用';
    }
    
    return {
        jsHeapUsed,
        jsHeapLimit,
        jsHeapUsagePercent,
        systemTotalGB: systemInfo.total_memory_gb,
        shouldUseRust,
        recommendation,
    };
}

/**
 * 打印内存状态到控制台
 */
export async function logMemoryStatus(): Promise<void> {
    const status = await getMemoryStatus();
    
    console.log('═══════════════════════════════════════════════════════');
    console.log('📊 内存状态报告');
    console.log('═══════════════════════════════════════════════════════');
    console.log(`JavaScript 堆内存:`);
    console.log(`  已使用: ${formatMemorySize(status.jsHeapUsed)}`);
    console.log(`  限制: ${formatMemorySize(status.jsHeapLimit)}`);
    console.log(`  使用率: ${status.jsHeapUsagePercent.toFixed(2)}%`);
    console.log(`系统总内存: ${status.systemTotalGB.toFixed(2)} GB`);
    console.log(`建议: ${status.recommendation}`);
    console.log(`是否使用 Rust 后端: ${status.shouldUseRust ? '是' : '否'}`);
    console.log('═══════════════════════════════════════════════════════');
}

/**
 * 智能处理数据（自动选择最佳方式）
 * 
 * 自动选择规则：
 * 1. 数据大小 >= 100MB：自动使用 Rust 后端
 * 2. JavaScript 堆使用率 > 70%：强制使用 Rust 后端（即使数据较小）
 * 3. 其他情况：使用 JavaScript 处理
 */
export async function smartProcessData(
    operation: 'process_image' | 'process_video' | 'process_file' | 'compress_data',
    data: string | File | Blob,
    options?: Record<string, any>
): Promise<string> {
    const status = await getMemoryStatus();
    
    // 如果内存使用率高，强制使用 Rust 后端
    const forceRust = status.shouldUseRust;
    if (forceRust) {
        console.log(`[MemoryBypass] 内存使用率 ${status.jsHeapUsagePercent.toFixed(2)}%，强制使用 Rust 后端处理`);
    }
    
    return processLargeData(operation, data, options, forceRust);
}

/**
 * 检查是否可以安全处理数据
 */
export async function canSafelyProcess(dataSize: number): Promise<{
    canProcess: boolean;
    reason: string;
    suggestion: string;
}> {
    const status = await getMemoryStatus();
    const dataSizeMB = dataSize / 1024 / 1024;
    const availableJSHeap = status.jsHeapLimit - status.jsHeapUsed;
    const availableJSHeapMB = availableJSHeap / 1024 / 1024;
    
    // 如果数据大小超过可用 JavaScript 堆内存，建议使用 Rust
    if (dataSizeMB > availableJSHeapMB) {
        return {
            canProcess: false,
            reason: `数据大小 (${dataSizeMB.toFixed(2)} MB) 超过可用 JavaScript 堆内存 (${availableJSHeapMB.toFixed(2)} MB)`,
            suggestion: '建议使用 Rust 后端处理，不受 JavaScript 堆限制',
        };
    }
    
    // 如果内存使用率超过 80%，建议使用 Rust
    if (status.jsHeapUsagePercent > 80) {
        return {
            canProcess: true,
            reason: `内存使用率较高 (${status.jsHeapUsagePercent.toFixed(2)}%)`,
            suggestion: '建议使用 Rust 后端处理，避免内存溢出',
        };
    }
    
    return {
        canProcess: true,
        reason: '内存充足，可以安全处理',
        suggestion: '可以使用 JavaScript 处理',
    };
}
