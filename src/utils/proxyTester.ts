/**
 * 代理测试工具
 * 用于测试和验证代理配置是否正确
 */

import { 
    isTauriApp, 
    isDevelopmentMode, 
    getEnvironmentConfig,
    getDashScopeUrl,
    getTauriProxyServerStatus,
    proxyApiRequest
} from './environment';

export interface ProxyTestResult {
    name: string;
    passed: boolean;
    message: string;
    details?: any;
}

/**
 * 测试环境检测
 */
export async function testEnvironmentDetection(): Promise<ProxyTestResult[]> {
    const results: ProxyTestResult[] = [];
    
    // 测试 Tauri 检测
    const isTauri = isTauriApp();
    results.push({
        name: 'Tauri 应用检测',
        passed: true,
        message: `检测到 Tauri 应用: ${isTauri}`,
        details: { isTauri },
    });
    
    // 测试开发模式检测
    const isDev = isDevelopmentMode();
    results.push({
        name: '开发模式检测',
        passed: true,
        message: `检测到开发模式: ${isDev}`,
        details: { isDev },
    });
    
    // 获取环境配置
    const config = getEnvironmentConfig();
    results.push({
        name: '环境配置获取',
        passed: true,
        message: '成功获取环境配置',
        details: config,
    });
    
    return results;
}

/**
 * 测试 DashScope URL 生成
 */
export async function testDashScopeUrlGeneration(): Promise<ProxyTestResult[]> {
    const results: ProxyTestResult[] = [];
    
    const testPaths = [
        '/api/v1/services/aigc/text-generation/qwen-turbo',
        '/api/v1/services/aigc/image-generation/generation',
        '/api/v1/services/aigc/video-generation/video-synthesis',
        '/api/v1/tasks/test-task-id',
    ];
    
    for (const path of testPaths) {
        try {
            const url = getDashScopeUrl(path);
            results.push({
                name: `URL 生成: ${path}`,
                passed: true,
                message: `生成的 URL: ${url}`,
                details: { path, url },
            });
        } catch (error) {
            results.push({
                name: `URL 生成: ${path}`,
                passed: false,
                message: `生成失败: ${error}`,
                details: { path, error },
            });
        }
    }
    
    return results;
}

/**
 * 测试 Tauri 代理服务器状态
 */
export async function testProxyServerStatus(): Promise<ProxyTestResult[]> {
    const results: ProxyTestResult[] = [];
    
    if (!isTauriApp()) {
        results.push({
            name: '代理服务器状态检查',
            passed: false,
            message: '不在 Tauri 应用中运行，跳过此测试',
        });
        return results;
    }
    
    try {
        const status = await getTauriProxyServerStatus();
        results.push({
            name: '代理服务器状态检查',
            passed: true,
            message: '成功获取代理服务器状态',
            details: status,
        });
    } catch (error) {
        results.push({
            name: '代理服务器状态检查',
            passed: false,
            message: `获取状态失败: ${error}`,
            details: { error },
        });
    }
    
    return results;
}

/**
 * 测试代理 API 请求
 */
export async function testProxyApiRequest(
    apiKey: string
): Promise<ProxyTestResult[]> {
    const results: ProxyTestResult[] = [];
    
    if (!isTauriApp()) {
        results.push({
            name: '代理 API 请求测试',
            passed: false,
            message: '不在 Tauri 应用中运行，跳过此测试',
        });
        return results;
    }
    
    try {
        // 测试一个简单的文本生成请求
        const response = await proxyApiRequest(
            '/api/v1/services/aigc/text-generation/qwen-turbo',
            'POST',
            {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            JSON.stringify({
                model: 'qwen-turbo',
                messages: [
                    {
                        role: 'user',
                        content: 'Hello, this is a test message.',
                    },
                ],
            })
        );
        
        results.push({
            name: '代理 API 请求测试',
            passed: true,
            message: '成功发送代理请求',
            details: { responseLength: response.length },
        });
    } catch (error) {
        results.push({
            name: '代理 API 请求测试',
            passed: false,
            message: `代理请求失败: ${error}`,
            details: { error },
        });
    }
    
    return results;
}

/**
 * 运行所有测试
 */
export async function runAllProxyTests(apiKey?: string): Promise<ProxyTestResult[]> {
    console.log('[ProxyTester] 开始运行代理测试...');
    
    const allResults: ProxyTestResult[] = [];
    
    // 测试环境检测
    console.log('[ProxyTester] 测试环境检测...');
    const envResults = await testEnvironmentDetection();
    allResults.push(...envResults);
    
    // 测试 URL 生成
    console.log('[ProxyTester] 测试 URL 生成...');
    const urlResults = await testDashScopeUrlGeneration();
    allResults.push(...urlResults);
    
    // 测试代理服务器状态
    console.log('[ProxyTester] 测试代理服务器状态...');
    const statusResults = await testProxyServerStatus();
    allResults.push(...statusResults);
    
    // 测试代理 API 请求（如果提供了 API Key）
    if (apiKey) {
        console.log('[ProxyTester] 测试代理 API 请求...');
        const apiResults = await testProxyApiRequest(apiKey);
        allResults.push(...apiResults);
    }
    
    // 输出测试结果
    console.log('[ProxyTester] 测试完成');
    console.table(allResults.map(r => ({
        测试项: r.name,
        状态: r.passed ? '✓ 通过' : '✗ 失败',
        信息: r.message,
    })));
    
    return allResults;
}

/**
 * 生成测试报告
 */
export function generateProxyTestReport(results: ProxyTestResult[]): string {
    const passed = results.filter(r => r.passed).length;
    const failed = results.filter(r => !r.passed).length;
    
    let report = `
# 代理配置测试报告

## 测试摘要
- 总测试数: ${results.length}
- 通过: ${passed}
- 失败: ${failed}
- 成功率: ${((passed / results.length) * 100).toFixed(2)}%

## 详细结果

`;
    
    for (const result of results) {
        report += `### ${result.name}
- 状态: ${result.passed ? '✓ 通过' : '✗ 失败'}
- 信息: ${result.message}
${result.details ? `- 详情: \`\`\`json\n${JSON.stringify(result.details, null, 2)}\n\`\`\`` : ''}

`;
    }
    
    return report;
}

/**
 * 在控制台中显示测试结果
 */
export function displayProxyTestResults(results: ProxyTestResult[]): void {
    console.group('[ProxyTester] 测试结果');
    
    for (const result of results) {
        const icon = result.passed ? '✓' : '✗';
        const style = result.passed 
            ? 'color: green; font-weight: bold;' 
            : 'color: red; font-weight: bold;';
        
        console.log(`%c${icon} ${result.name}`, style);
        console.log(`  ${result.message}`);
        
        if (result.details) {
            console.log('  详情:', result.details);
        }
    }
    
    console.groupEnd();
}
