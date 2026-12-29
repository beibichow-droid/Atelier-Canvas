/**
 * 使用示例：如何在你的应用中使用 nativeStore
 */

import { saveToDisk, saveBatchToDisk } from './nativeStore';

// 示例 1: 保存单个文件
async function saveVideoExample() {
  try {
    // 假设你从 API 获取了一个视频 Blob
    const response = await fetch('https://example.com/video.mp4');
    const blob = await response.blob();
    
    // 保存到本地
    const savedPath = await saveToDisk(blob, 'my-video.mp4');
    console.log('视频已保存到:', savedPath);
    
  } catch (error) {
    console.error('保存失败:', error);
  }
}

// 示例 2: 保存多个文件
async function saveBatchExample() {
  try {
    const files = [
      { blob: new Blob(['Hello']), filename: 'file1.txt' },
      { blob: new Blob(['World']), filename: 'file2.txt' }
    ];
    
    const savedPaths = await saveBatchToDisk(files);
    console.log('已保存文件:', savedPaths);
    
  } catch (error) {
    console.error('批量保存失败:', error);
  }
}

// 示例 3: 在 React 组件中使用
/*
import { saveToDisk } from '@/utils/nativeStore';

function DownloadButton({ videoUrl }: { videoUrl: string }) {
  const handleDownload = async () => {
    try {
      const response = await fetch(videoUrl);
      const blob = await response.blob();
      await saveToDisk(blob, `video-${Date.now()}.mp4`);
      alert('下载成功！');
    } catch (error) {
      alert('下载失败: ' + error);
    }
  };

  return <button onClick={handleDownload}>下载视频</button>;
}
*/
