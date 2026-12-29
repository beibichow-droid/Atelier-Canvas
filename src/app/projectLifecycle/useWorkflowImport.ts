import { useCallback } from 'react';
import type { CanvasNode } from '../../types';
import type { UseProjectIOParams } from '../../hooks/useProjectIO';
import { generateId } from '../../utils/helpers';
import { countUrls, convertUrlsToDataURLs } from '../../utils/urlConverter';
import { createSaveLocalCacheFallback } from '../../utils/saveLocalCacheFallback';
import { mergeCharacterLibrary } from '../../utils/characterLibrary';
import { commitWorkflowAppend, prepareWorkflowAppend } from './commitWorkflowAppend';
import { StaleProjectImport, type createProjectImportRequests } from './projectImportRequest';

export function useWorkflowImport({ setNodes, setConnections, setCharacterLibrary, setGroups, onProgress, importRequests }: Pick<UseProjectIOParams, 'setNodes' | 'setConnections' | 'setCharacterLibrary' | 'setGroups' | 'onProgress'> & {
    importRequests: ReturnType<typeof createProjectImportRequests>;
}) {
    // 导入工作流
    const handleImportWorkflow = useCallback(() => {
        const request = importRequests.begin();
        const report: NonNullable<UseProjectIOParams['onProgress']> = (...args) => {
            if (request.isCurrent()) onProgress?.(...args);
        };
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            
            try {
                request.assertCurrent();
                const text = await file.text();
                request.assertCurrent();
                const workflowData = JSON.parse(text);
                const prepared = prepareWorkflowAppend(workflowData, generateId);
                if (!prepared) {
                    console.error('[useProjectIO] ❌ 无效的工作流文件');
                    report(0, '', 'import');
                    return;
                }

                let newNodes = prepared.nodes;
                // 【导入优化】检测外部 URL，预转换为 DataURL，404 时用占位符替换
                const urlCount = countUrls(newNodes);
                if (urlCount > 0) {
                    report(5, `检测到 ${urlCount} 个外部资源，正在转换...`, 'import');
                    const failedResources: string[] = [];
                    const totalItems = { count: urlCount, current: 0 };
                    const convertedNodes = await convertUrlsToDataURLs(
                        newNodes, 0,
                        (p, msg) => report(5 + p * 0.1, msg, 'import'),
                        totalItems, failedResources,
                        { onFailedBehavior: 'placeholder', silentFail: true, localCacheFallback: createSaveLocalCacheFallback() }
                    ) as CanvasNode[];
                    if (failedResources.length > 0) {
                        console.log(`[useProjectIO] 工作流导入: ${failedResources.length} 个资源不可用，已替换为占位符`);
                    }
                    request.assertCurrent();
                    newNodes = convertedNodes;
                }

                commitWorkflowAppend({ ...prepared, nodes: newNodes }, { setNodes, setConnections, setGroups }, request.isCurrent);

                // 如果工作流中包含角色库，也进行合并
                if (workflowData.characterLibrary && Array.isArray(workflowData.characterLibrary)) {
                    await mergeCharacterLibrary(workflowData.characterLibrary, setCharacterLibrary, report, request.isCurrent);
                }

                // 【修复】导入完成后必须通知进度 100% 并关闭加载界面，否则 DATA INGESTION 会一直显示
                report(100, '加载完成！', 'import');
                setTimeout(() => report(0, '', 'import'), 100);

                console.log(`[useProjectIO] ✅ 成功导入 ${newNodes.length} 个节点、${prepared.connections.length} 条连接和 ${prepared.groups.length} 个分组`);
            } catch (error) {
                if (error instanceof StaleProjectImport || !request.isCurrent()) return;
                console.error('导入工作流失败:', error);
                console.error('[useProjectIO] ❌ 导入工作流失败，请检查文件格式');
                report(0, '', 'import');
            }
        };
        input.click();
    }, [setNodes, setConnections, setCharacterLibrary, setGroups, onProgress, importRequests]);

    return handleImportWorkflow;
}
