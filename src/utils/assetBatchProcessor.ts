/**
 * 资源批量处理工具
 * 用于优化项目导出时的资源处理性能
 */

const MAX_PARALLEL = 10; // 最大并行处理数

/**
 * 批量将 Blob URL 转换为 Base64
 */
export async function blobUrlsToBase64Batch(
    blobUrls: string[],
    maxParallel: number = MAX_PARALLEL
): Promise<(string | null)[]> {
    const results: (string | null)[] = new Array(blobUrls.length).fill(null);
    
    // 分批处理，避免并发过多
    for (let i = 0; i < blobUrls.length; i += maxParallel) {
        const batch = blobUrls.slice(i, i + maxParallel);
        const batchResults = await Promise.all(
            batch.map(async (url) => {
                try {
                    const response = await fetch(url);
                    const blob = await response.blob();
                    return new Promise<string | null>((resolve) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(reader.result as string);
                        reader.onerror = () => {
                            console.error('Failed to read blob');
                            resolve(null);
                        };
                        reader.readAsDataURL(blob);
                    });
                } catch (error) {
                    console.error('Failed to convert blob URL:', error);
                    return null;
                }
            })
        );
        
        // 将结果填充到对应位置
        batchResults.forEach((result, idx) => {
            results[i + idx] = result;
        });
    }
    
    return results;
}

/**
 * 批量从 IndexedDB 读取内容
 */
export async function readContentsFromIndexedDBBatch(
    contentIds: string[]
): Promise<Map<string, string>> {
    return new Promise((resolve) => {
        const results = new Map<string, string>();
        
        if (contentIds.length === 0) {
            resolve(results);
            return;
        }
        
        try {
            const request = indexedDB.open('qiaodoumayi_content_store');
            
            request.onsuccess = () => {
                const db = request.result;
                const transaction = db.transaction('contents', 'readonly');
                const store = transaction.objectStore('contents');
                
                let completed = 0;
                
                contentIds.forEach((contentId) => {
                    const getRequest = store.get(contentId);
                    
                    getRequest.onsuccess = () => {
                        const record = getRequest.result;
                        if (record && record.content) {
                            results.set(contentId, record.content);
                        }
                        completed++;
                        if (completed === contentIds.length) {
                            db.close();
                            resolve(results);
                        }
                    };
                    
                    getRequest.onerror = () => {
                        console.error('Failed to read content:', contentId);
                        completed++;
                        if (completed === contentIds.length) {
                            db.close();
                            resolve(results);
                        }
                    };
                });
            };
            
            request.onerror = () => {
                console.error('Failed to open IndexedDB:', request.error);
                resolve(results);
            };
        } catch (error) {
            console.error('Error reading from IndexedDB:', error);
            resolve(results);
        }
    });
}

/**
 * 批量转换 URL（支持 Blob URL 和 IndexedDB 引用）
 */
export async function convertUrlsBatch(
    urls: Array<{ url: string; id: string }>,
    onProgress?: (current: number, total: number) => void
): Promise<Map<string, string>> {
    const results = new Map<string, string>();
    
    // 分类 URL
    const blobUrls: Array<{ url: string; id: string; index: number }> = [];
    const dbRefs: Array<{ url: string; id: string; index: number }> = [];
    const dataUrls: Array<{ url: string; id: string }> = [];
    
    urls.forEach((item, index) => {
        if (item.url.startsWith('blob:')) {
            blobUrls.push({ ...item, index });
        } else if (item.url.startsWith('content_ref:')) {
            dbRefs.push({ ...item, index });
        } else if (item.url.startsWith('data:')) {
            dataUrls.push(item);
        }
    });
    
    let processed = 0;
    
    // 处理直接的 data URL（最快）
    dataUrls.forEach(({ url, id }) => {
        results.set(id, url);
        processed++;
        onProgress?.(processed, urls.length);
    });
    
    // 批量处理 Blob URLs
    if (blobUrls.length > 0) {
        const urlList = blobUrls.map(item => item.url);
        const base64Results = await blobUrlsToBase64Batch(urlList);
        
        blobUrls.forEach((item, idx) => {
            const base64 = base64Results[idx];
            if (base64) {
                results.set(item.id, base64);
            }
            processed++;
            onProgress?.(processed, urls.length);
        });
    }
    
    // 批量处理 IndexedDB 引用
    if (dbRefs.length > 0) {
        const contentIds = dbRefs.map(item => item.url.replace('content_ref:', ''));
        const dbContents = await readContentsFromIndexedDBBatch(contentIds);
        
        dbRefs.forEach(item => {
            const contentId = item.url.replace('content_ref:', '');
            const content = dbContents.get(contentId);
            if (content) {
                results.set(item.id, content);
            }
            processed++;
            onProgress?.(processed, urls.length);
        });
    }
    
    return results;
}

/**
 * 从对象中提取所有需要转换的 URL
 */
export function extractUrlsFromObject(
    obj: any,
    prefix: string = ''
): Array<{ url: string; id: string; path: string }> {
    const urls: Array<{ url: string; id: string; path: string }> = [];
    
    const extract = (current: any, currentPath: string) => {
        if (!current || typeof current !== 'object') return;
        
        // 处理数组
        if (Array.isArray(current)) {
            current.forEach((item, index) => {
                extract(item, `${currentPath}[${index}]`);
            });
            return;
        }
        
        // 处理对象的每个属性
        for (const [key, value] of Object.entries(current)) {
            const path = currentPath ? `${currentPath}.${key}` : key;
            
            // 检查是否是需要转换的 URL 字段
            if (typeof value === 'string' && 
                (value.startsWith('blob:') || value.startsWith('content_ref:'))) {
                urls.push({
                    url: value,
                    id: `${prefix}_${path}`,
                    path: path,
                });
            } else if (typeof value === 'object' && value !== null) {
                extract(value, path);
            }
        }
    };
    
    extract(obj, '');
    return urls;
}
