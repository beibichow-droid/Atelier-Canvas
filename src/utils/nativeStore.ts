import { mkdir, writeFile, exists } from '@tauri-apps/plugin-fs';
import { join, documentDir } from '@tauri-apps/api/path';
import { sanitizeDownloadFileName } from './downloadFileName';

/**
 * 获取用户设置的下载目录
 * @returns { path: string, isAbsolute: boolean } - 下载目录路径和是否为绝对路径
 */
export function getDownloadDirectory(): { path: string; isAbsolute: boolean } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { path: 'Qiaodoumayi_Media', isAbsolute: false };
  }

  const savedDirectory = localStorage.getItem('qiaodoumayi_download_directory')?.trim();
  if (savedDirectory) {
    const isAbsolute =
      savedDirectory.startsWith('/') ||
      /^[A-Za-z]:[/\\]/.test(savedDirectory) ||
      savedDirectory.startsWith('\\\\');
    return { path: savedDirectory, isAbsolute };
  }

  return { path: 'Qiaodoumayi_Media', isAbsolute: false };
}

async function writeToDownloadDirectory(uint8Array: Uint8Array, safeName: string): Promise<string> {
  const { path: savedDirectory, isAbsolute } = getDownloadDirectory();
  let folderPath: string;
  let filePath: string;

  if (isAbsolute) {
    folderPath = savedDirectory;
    filePath = await join(savedDirectory, safeName);

    try {
      const folderExists = await exists(folderPath);
      if (!folderExists) {
        await mkdir(folderPath, { recursive: true });
        console.log(`✅ 已创建文件夹: ${folderPath}`);
      }
    } catch (mkdirError) {
      console.warn('[saveToDisk] 绝对路径创建失败，尝试使用默认目录:', mkdirError);
      const docDir = await documentDir();
      folderPath = await join(docDir, 'Qiaodoumayi_Media');
      filePath = await join(folderPath, safeName);
      const defaultExists = await exists(folderPath);
      if (!defaultExists) {
        await mkdir(folderPath, { recursive: true });
      }
      await writeFile(filePath, uint8Array);
      console.log(`✅ 文件已保存（使用默认目录）: ${filePath}`);
      return filePath;
    }

    await writeFile(filePath, uint8Array);
  } else {
    const docDir = await documentDir();
    folderPath = await join(docDir, savedDirectory);
    filePath = await join(folderPath, safeName);

    const folderExists = await exists(folderPath);
    if (!folderExists) {
      await mkdir(folderPath, { recursive: true });
      console.log(`✅ 已创建文件夹: ${folderPath}`);
    }

    await writeFile(filePath, uint8Array);
  }

  console.log(`✅ 文件已保存: ${filePath}`);
  return filePath;
}

/**
 * 将 Blob 保存到本地磁盘（使用 Tauri v2 FS 插件）
 * @param blob - 要保存的 Blob 对象
 * @param filename - 文件名（例如：'video.mp4'）
 * @returns Promise<string> - 保存成功返回完整路径
 */
export async function saveToDisk(blob: Blob, filename: string): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);
  const safeName = sanitizeDownloadFileName(filename);

  try {
    return await writeToDownloadDirectory(uint8Array, safeName);
  } catch (error) {
    const extMatch = safeName.match(/(\.[^.]+)$/);
    const ext = extMatch?.[1] ?? '';
    const fallbackName = sanitizeDownloadFileName(`download_${Date.now()}${ext}`, 40);
    try {
      console.warn('[saveToDisk] Retrying with short filename after error:', error);
      return await writeToDownloadDirectory(uint8Array, fallbackName);
    } catch (retryError) {
      console.error('❌ 保存文件失败:', retryError);
      throw new Error(`保存文件失败: ${retryError instanceof Error ? retryError.message : String(retryError)}`);
    }
  }
}

/**
 * 批量保存文件
 * @param files - 文件数组 { blob: Blob, filename: string }[]
 * @returns Promise<string[]> - 保存成功的文件路径数组
 */
export async function saveBatchToDisk(
  files: Array<{ blob: Blob; filename: string }>
): Promise<string[]> {
  const results: string[] = [];

  for (const file of files) {
    try {
      const path = await saveToDisk(file.blob, file.filename);
      results.push(path);
    } catch (error) {
      console.error(`❌ 保存 ${file.filename} 失败:`, error);
    }
  }

  return results;
}
