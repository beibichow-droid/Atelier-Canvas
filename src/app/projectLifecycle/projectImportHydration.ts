import { containsBase64Media, estimateBase64Size } from '../../utils/blobSerialization';
import { convertUrlsToDataURLs, countUrls } from '../../utils/urlConverter';
import { createSaveLocalCacheFallback } from '../../utils/saveLocalCacheFallback';
import type { ImportProgress } from './projectImportPreparation';

export async function hydrateImportedProject(
    projectData: any,
    isTauri: boolean,
    onProgress?: ImportProgress,
    createObjectURL?: (blob: Blob) => string,
) {
    // 【导入优化】
    // - 浏览器模式：先转换外部 URL（404 时用占位符），避免无效 URL 反复加载失败
    // - Tauri 容器导入（方案1）：Rust 已回填为本地绝对路径，不能在这里再把 Windows 路径转成 Base64（会再次 OOM）
    if (!isTauri) {
        const urlCount = countUrls(projectData);
        if (urlCount > 0) {
            onProgress?.(5, `检测到 ${urlCount} 个外部资源，正在转换...`, 'import');
            const failedResources: string[] = [];
            const totalItems = { count: urlCount, current: 0 };
            projectData = await convertUrlsToDataURLs(
                projectData, 0,
                (p, msg) => onProgress?.(5 + p * 0.08, msg, 'import'),
                totalItems, failedResources,
                { onFailedBehavior: 'placeholder', silentFail: true, localCacheFallback: createSaveLocalCacheFallback() }
            ) as any;
            if (failedResources.length > 0) {
                console.log(`[useProjectIO] 项目导入: ${failedResources.length} 个资源不可用，已替换为占位符`);
            }
        }
    }

    // 【关键】检查是否包含 Base64 媒体数据
    const hasBase64 = containsBase64Media(projectData);
    
    if (hasBase64) {
        const estimatedSize = estimateBase64Size(projectData);
        console.log(`[useProjectIO] 检测到 Base64 数据，估计大小: ${(estimatedSize / 1024 / 1024).toFixed(2)}MB`);
        
        // 【优化】对于大型项目（>20MB），使用流式 Hydration
        if (estimatedSize > 20 * 1024 * 1024) {
            console.log('[useProjectIO] 大型项目检测，使用流式 Hydration...');
            onProgress?.(15, '正在优化大型项目（流式处理）...', 'import');
            
            const { hydrateProjectDataStreaming } = await import('../../utils/blobSerialization');
            const { data: hydratedData, stats } = await hydrateProjectDataStreaming(
                projectData,
                (progress, message) => {
                    onProgress?.(15 + progress * 0.1, message, 'import');
                },
                10,
                createObjectURL,
            );
            projectData = hydratedData;
            
            console.log(`[useProjectIO] ✅ 流式 Hydration 完成！`);
            console.log(`  - 转换图片: ${stats.converted} 张`);
            console.log(`  - 节省内存: ${(stats.totalSize / 1024 / 1024).toFixed(2)}MB`);
            console.log(`  - 跳过项目: ${stats.skipped} 个`);
            
            onProgress?.(25, `已优化 ${stats.converted} 张图片，节省 ${(stats.totalSize / 1024 / 1024).toFixed(2)}MB 内存`, 'import');
        } else {
            // 小型项目使用普通 Hydration
            console.log('[useProjectIO] 开始 Hydration（Base64 → Blob URL）...');
            onProgress?.(15, '正在优化内存数据（Base64 → Blob URL）...', 'import');
            
            const { hydrateProjectData } = await import('../../utils/blobSerialization');
            const { data: hydratedData, stats } = await hydrateProjectData(projectData, 10, createObjectURL);
            projectData = hydratedData;
            
            console.log(`[useProjectIO] ✅ Hydration 完成！`);
            console.log(`  - 转换图片: ${stats.converted} 张`);
            console.log(`  - 节省内存: ${(stats.totalSize / 1024 / 1024).toFixed(2)}MB`);
            console.log(`  - 跳过项目: ${stats.skipped} 个`);
            
            onProgress?.(25, `已优化 ${stats.converted} 张图片，节省 ${(stats.totalSize / 1024 / 1024).toFixed(2)}MB 内存`, 'import');
        }
    } else {
        console.log('[useProjectIO] 未检测到 Base64 数据，跳过 Hydration');
    }
    
    return projectData;
}

