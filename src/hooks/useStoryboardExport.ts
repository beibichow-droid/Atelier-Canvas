import { useCallback } from 'react';
import type { CanvasNode } from '../types';
import { tUi } from '../i18n/uiLanguage';


interface ExportShot {
  shot_number: number;
  shot_size: string;
  description_zh: string;
  description_en: string;
  prompt: string;
  image_url: string; // 向后兼容：第一张图片
  image_urls?: string[]; // 新增：多图数组
  time_range: string;
  camera: string;
  camera_angle?: string;
  tags: string[];
  dialogue?: string;
  character?: string;
  model?: string;
  ratio?: string;
  duration?: string;
  resolution?: string;
}

interface ExportData {
  version: string;
  projectTitle: string;
  exportedAt: string;
  total_shots: number;
  layout_specification?: string;
  shots: ExportShot[];
}

export const useStoryboardExport = () => {
  /**
   * 导出分镜表为JSON格式
   */
  const exportStoryboardJSON = useCallback((node: CanvasNode) => {
    if (node.type !== 'storyboard-node') {
      throw new Error('节点类型错误');
    }

    const shots = (node.settings?.shots as Array<Record<string, unknown>>) || [];
    
    // 获取图片数组（支持向后兼容）
    const getImageUrls = (shot: Record<string, unknown>): string[] => {
      if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
        return shot.image_urls as string[];
      }
      if (shot.image_url && typeof shot.image_url === 'string') {
        return [shot.image_url];
      }
      return [];
    };

    const exportShots: ExportShot[] = shots.map((shot, idx) => {
      const imageUrls = getImageUrls(shot);
      return {
        shot_number: (shot.scene_index as number) || idx + 1,
        shot_size: (shot.shot_size as string) || (shot.camera as string) || '中景',
        description_zh: (shot.description_zh as string) || (shot.description as string) || '',
        description_en: (shot.description_en as string) || '',
        prompt: (shot.prompt as string) || '',
        image_url: imageUrls[0] || '', // 向后兼容：第一张图片
        ...(imageUrls.length > 1 ? { image_urls: imageUrls } : {}), // 多图时添加image_urls字段
        time_range: (shot.time_range as string) || '',
        camera: (shot.camera as string) || '',
        camera_angle: (shot.camera_angle as string) || '',
        tags: (shot.tags as string[]) || [],
        dialogue: (shot.dialogue as string) || '',
        character: (shot.character as string) || '',
        model: (shot.model as string) || 'sora-2',
        ratio: (shot.ratio as string) || '16:9',
        duration: (shot.duration as string) || '15s',
        resolution: (shot.resolution as string) || '1080P'
      };
    });

    // 获取布局规格（如果有）
    const layoutSpec = (node.settings?.layout_specification as string) || 
                       (node.settings?.jsonData ? 
                         (() => {
                           try {
                             const parsed = JSON.parse(node.settings.jsonData as string);
                             return parsed?.layout_specification;
                           } catch {
                             return undefined;
                           }
                         })() : 
                         undefined);

    const exportData: ExportData = {
      version: '1.0',
      projectTitle: (node.settings?.projectTitle as string) || '分镜表',
      exportedAt: new Date().toISOString(),
      total_shots: exportShots.length,
      ...(layoutSpec ? { layout_specification: layoutSpec } : {}),
      shots: exportShots
    };

    // 创建下载 - 安全序列化
    let jsonString: string;
    try {
      jsonString = JSON.stringify(exportData, null, 2);
    } catch (err) {
      if (err instanceof RangeError && err.message.includes('Invalid string length')) {
        console.warn('数据过大，使用紧凑格式');
        jsonString = JSON.stringify(exportData);
      } else {
        throw err;
      }
    }
    
    const blob = new Blob([jsonString], { 
      type: 'application/json' 
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exportData.projectTitle}_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  /**
   * 导出分镜表为CSV格式
   */
  const exportStoryboardCSV = useCallback((node: CanvasNode) => {
    if (node.type !== 'storyboard-node') {
      throw new Error('节点类型错误');
    }

    const shots = (node.settings?.shots as Array<Record<string, unknown>>) || [];
    
    // CSV头部（中英文）
    const headers = [
      '镜号', '画面URL', '中文描述', '英文描述', '对白/旁白', 
      '角色', '景别', '角度', '运镜', '时长', '提示词'
    ];
    
    // 获取图片数组（支持向后兼容）
    const getImageUrls = (shot: Record<string, unknown>): string[] => {
      if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
        return shot.image_urls as string[];
      }
      if (shot.image_url && typeof shot.image_url === 'string') {
        return [shot.image_url];
      }
      return [];
    };

    // CSV数据行
    const rows = shots.map(shot => {
      const imageUrls = getImageUrls(shot);
      return [
        String(shot.scene_index || ''),
        imageUrls.length > 0 ? imageUrls.join('; ') : '', // 多图用分号分隔
        String(shot.description_zh || shot.description || ''),
        String(shot.description_en || ''),
        String(shot.dialogue || ''),
        String(shot.character || ''),
        String(shot.shot_size || ''),
        String(shot.camera_angle || ''),
        String(shot.camera || ''),
        String(shot.duration || ''),
        String(shot.prompt || '')
      ];
    });
    
    // 构建CSV内容（处理特殊字符和换行）
    const escapeCSV = (str: string) => {
      const strValue = String(str);
      // 如果包含逗号、引号或换行符，需要用引号包裹，并转义引号
      if (strValue.includes(',') || strValue.includes('"') || strValue.includes('\n') || strValue.includes('\r')) {
        return `"${strValue.replace(/"/g, '""')}"`;
      }
      return strValue;
    };
    
    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => escapeCSV(cell)).join(','))
    ].join('\n');
    
    // 添加BOM以支持Excel正确显示中文
    const blob = new Blob(['\ufeff' + csvContent], { 
      type: 'text/csv;charset=utf-8;' 
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CineScript-Storyboard-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    // 显示成功提示
    return true;
  }, []);

  /**
   * 导出分镜表为PDF格式（包含图片）
   */
  const exportStoryboardPDF = useCallback(async (node: CanvasNode): Promise<boolean> => {
    if (node.type !== 'storyboard-node') {
      throw new Error('节点类型错误');
    }

    const shots = (node.settings?.shots as Array<Record<string, unknown>>) || [];
    if (shots.length === 0) {
      alert(tUi("没有可导出的镜头"));
      return false;
    }

    // 动态加载jsPDF库
    let jsPDF: any;
    try {
      // 检查是否已经加载
      if ((window as any).jspdf) {
        jsPDF = (window as any).jspdf.jsPDF;
      } else {
        // 动态加载jsPDF
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
          script.onload = () => {
            jsPDF = (window as any).jspdf.jsPDF;
            resolve();
          };
          script.onerror = () => reject(new Error('Failed to load jsPDF'));
          document.head.appendChild(script);
        });
      }
    } catch (error) {
      console.error('[Export] 加载jsPDF失败:', error);
      alert(tUi("加载PDF库失败，请检查网络连接"));
      return false;
    }

    try {
      // 创建PDF文档（A4横向）
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      // 使用Canvas渲染中文文本为图片
      const renderTextAsImage = (text: string, fontSize: number, maxWidth?: number, color: string = '#000000'): { dataUrl: string; width: number; height: number; lines: number } => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return { dataUrl: '', width: 0, height: 0, lines: 0 };
        }

        // 设置字体（支持中文）
        ctx.font = `${fontSize}px "Noto Sans SC", "Microsoft YaHei", "SimHei", "PingFang SC", "Hiragino Sans GB", sans-serif`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';

        // 检查是否包含中文
        const hasChinese = /[\u4e00-\u9fa5]/.test(text);

        if (maxWidth) {
          // 文本换行处理
          const words = text.split('');
          const lines: string[] = [];
          let currentLine = '';

          for (let i = 0; i < words.length; i++) {
            const testLine = currentLine + words[i];
            const metrics = ctx.measureText(testLine);
            
            if (metrics.width > maxWidth && currentLine.length > 0) {
              lines.push(currentLine);
              currentLine = words[i];
            } else {
              currentLine = testLine;
            }
          }
          if (currentLine.length > 0) {
            lines.push(currentLine);
          }

          // 计算canvas尺寸
          const lineHeight = fontSize * 1.3;
          const padding = 2;
          let maxLineWidth = 0;
          lines.forEach(line => {
            const width = ctx.measureText(line).width;
            if (width > maxLineWidth) maxLineWidth = width;
          });

          canvas.width = Math.ceil(maxLineWidth) + padding * 2;
          canvas.height = Math.ceil(lines.length * lineHeight) + padding * 2;

          // 重新设置上下文（canvas尺寸改变后需要重新设置）
          ctx.font = `${fontSize}px "Noto Sans SC", "Microsoft YaHei", "SimHei", "PingFang SC", "Hiragino Sans GB", sans-serif`;
          ctx.fillStyle = color;
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';

          // 绘制文本
          lines.forEach((line, index) => {
            ctx.fillText(line, padding, padding + index * lineHeight);
          });

          return {
            dataUrl: canvas.toDataURL('image/png'),
            width: canvas.width * 0.264583, // 转换为mm (1px = 0.264583mm)
            height: canvas.height * 0.264583,
            lines: lines.length
          };
        } else {
          // 单行文本
          const metrics = ctx.measureText(text);
          const padding = 2;
          canvas.width = Math.ceil(metrics.width) + padding * 2;
          canvas.height = Math.ceil(fontSize) + padding * 2;

          // 重新设置上下文
          ctx.font = `${fontSize}px "Noto Sans SC", "Microsoft YaHei", "SimHei", "PingFang SC", "Hiragino Sans GB", sans-serif`;
          ctx.fillStyle = color;
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';

          ctx.fillText(text, padding, padding);

          return {
            dataUrl: canvas.toDataURL('image/png'),
            width: canvas.width * 0.264583,
            height: canvas.height * 0.264583,
            lines: 1
          };
        }
      };

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const contentWidth = pageWidth - margin * 2;
      const contentHeight = pageHeight - margin * 2;

      // 获取图片数组（支持向后兼容）
      const getImageUrls = (shot: Record<string, unknown>): string[] => {
        if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
          return shot.image_urls as string[];
        }
        if (shot.image_url && typeof shot.image_url === 'string') {
          return [shot.image_url];
        }
        return [];
      };

      // 加载图片并转换为base64
      const loadImageAsBase64 = (url: string): Promise<{ base64: string; width: number; height: number }> => {
        return new Promise((resolve, reject) => {
          // 如果是base64，直接解析
          if (url.startsWith('data:')) {
            const img = new Image();
            img.onload = () => {
              resolve({ base64: url, width: img.naturalWidth, height: img.naturalHeight });
            };
            img.onerror = () => reject(new Error('Base64图片解析失败'));
            img.src = url;
            return;
          }

          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = img.naturalWidth;
              canvas.height = img.naturalHeight;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                reject(new Error('无法创建canvas上下文'));
                return;
              }
              ctx.drawImage(img, 0, 0);
              const base64 = canvas.toDataURL('image/jpeg', 0.8);
              resolve({ base64, width: img.naturalWidth, height: img.naturalHeight });
            } catch (error) {
              reject(error);
            }
          };
          img.onerror = () => reject(new Error('图片加载失败'));
          img.src = url;
        });
      };

      let currentY = margin;
      const shotHeight = 60; // 每个镜头的高度（mm）
      const imageWidth = 50; // 图片宽度（mm）
      const imageHeight = 35; // 图片高度（mm）
      const textStartX = margin + imageWidth + 8;

      // 添加标题（使用Canvas渲染中文）
      const projectTitle = (node.settings?.projectTitle as string) || '分镜表';
      const titleImage = renderTextAsImage(projectTitle, 18, undefined, '#000000');
      if (titleImage.dataUrl) {
        pdf.addImage(titleImage.dataUrl, 'PNG', margin, currentY, titleImage.width, titleImage.height);
      }
      currentY += 10;

      // 导出时间和镜头总数
      const exportTime = `导出时间: ${new Date().toLocaleString('zh-CN')}`;
      const shotCount = `镜头总数: ${shots.length}`;
      const timeImage = renderTextAsImage(exportTime, 10, undefined, '#666666');
      const countImage = renderTextAsImage(shotCount, 10, undefined, '#666666');
      if (timeImage.dataUrl) {
        pdf.addImage(timeImage.dataUrl, 'PNG', margin, currentY, timeImage.width, timeImage.height);
      }
      if (countImage.dataUrl) {
        pdf.addImage(countImage.dataUrl, 'PNG', pageWidth - margin - countImage.width, currentY, countImage.width, countImage.height);
      }
      currentY += 12;

      // 绘制每个镜头
      for (let i = 0; i < shots.length; i++) {
        const shot = shots[i];
        
        // 检查是否需要新页面
        if (currentY + shotHeight > pageHeight - margin) {
          pdf.addPage();
          currentY = margin;
        }

        const imageUrls = getImageUrls(shot);
        const shotNumber = (shot.scene_index as number) || i + 1;
        const descriptionZh = (shot.description_zh as string) || (shot.description as string) || '';
        const descriptionEn = (shot.description_en as string) || '';
        const prompt = (shot.prompt as string) || '';
        const camera = (shot.camera as string) || '';
        const duration = (shot.duration as string) || '15s';
        const model = (shot.model as string) || '';

        // 绘制分隔线
        pdf.setDrawColor(200, 200, 200);
        pdf.line(margin, currentY - 2, pageWidth - margin, currentY - 2);

        // 绘制镜头编号（使用Canvas渲染中文）
        const shotLabel = `镜头 ${shotNumber}`;
        const shotLabelImage = renderTextAsImage(shotLabel, 14, undefined, '#000000');
        if (shotLabelImage.dataUrl) {
          pdf.addImage(shotLabelImage.dataUrl, 'PNG', margin, currentY + 5, shotLabelImage.width, shotLabelImage.height);
        }

        // 绘制图片（如果有）
        if (imageUrls.length > 0) {
          try {
            const imageData = await loadImageAsBase64(imageUrls[0]);
            // 计算图片尺寸，保持宽高比
            const imgAspectRatio = imageData.width / imageData.height;
            let finalWidth = imageWidth;
            let finalHeight = imageHeight;
            
            if (imgAspectRatio > imageWidth / imageHeight) {
              finalHeight = imageWidth / imgAspectRatio;
            } else {
              finalWidth = imageHeight * imgAspectRatio;
            }
            
            pdf.addImage(imageData.base64, 'JPEG', margin, currentY + 8, finalWidth, finalHeight);
            
            // 如果有多张图片，显示数量
            if (imageUrls.length > 1) {
              pdf.setFontSize(8);
              pdf.setFillColor(0, 0, 0, 0.7);
              pdf.rect(margin + finalWidth - 15, currentY + 8, 15, 8, 'F');
              pdf.setTextColor(255, 255, 255);
              pdf.text(`+${imageUrls.length - 1}`, margin + finalWidth - 12, currentY + 8 + 6);
              pdf.setTextColor(0, 0, 0);
            }
          } catch (error) {
            console.warn(`[Export] 镜头 ${shotNumber} 图片加载失败:`, error);
            // 如果图片加载失败，绘制占位符
            pdf.setFillColor(240, 240, 240);
            pdf.rect(margin, currentY + 8, imageWidth, imageHeight, 'F');
            pdf.setDrawColor(200, 200, 200);
            pdf.rect(margin, currentY + 8, imageWidth, imageHeight, 'S');
            const errorImage = renderTextAsImage('图片加载失败', 8, undefined, '#969696');
            if (errorImage.dataUrl) {
              pdf.addImage(errorImage.dataUrl, 'PNG', margin + imageWidth / 2 - errorImage.width / 2, currentY + 8 + imageHeight / 2 - errorImage.height / 2, errorImage.width, errorImage.height);
            }
          }
        } else {
          // 无图片占位符
          pdf.setFillColor(240, 240, 240);
          pdf.rect(margin, currentY + 8, imageWidth, imageHeight, 'F');
          pdf.setDrawColor(200, 200, 200);
          pdf.rect(margin, currentY + 8, imageWidth, imageHeight, 'S');
          const noImageText = renderTextAsImage('无图片', 8, undefined, '#969696');
          if (noImageText.dataUrl) {
            pdf.addImage(noImageText.dataUrl, 'PNG', margin + imageWidth / 2 - noImageText.width / 2, currentY + 8 + imageHeight / 2 - noImageText.height / 2, noImageText.width, noImageText.height);
          }
        }

        // 绘制文本信息（使用Canvas渲染中文）
        let textY = currentY + 10;
        
        if (descriptionZh) {
          const descImage = renderTextAsImage(descriptionZh, 11, contentWidth - imageWidth - 8, '#000000');
          if (descImage.dataUrl) {
            pdf.addImage(descImage.dataUrl, 'PNG', textStartX, textY, descImage.width, descImage.height);
            textY += descImage.height + 3;
          }
        }
        
        if (descriptionEn) {
          const descEnImage = renderTextAsImage(descriptionEn, 9, contentWidth - imageWidth - 8, '#646464');
          if (descEnImage.dataUrl) {
            pdf.addImage(descEnImage.dataUrl, 'PNG', textStartX, textY, descEnImage.width, descEnImage.height);
            textY += descEnImage.height + 3;
          }
        }
        
        // 绘制元数据
        const metadata = [model, camera, duration].filter(Boolean).join(' | ');
        if (metadata) {
          const metadataImage = renderTextAsImage(metadata, 8, contentWidth - imageWidth - 8, '#646464');
          if (metadataImage.dataUrl) {
            pdf.addImage(metadataImage.dataUrl, 'PNG', textStartX, textY + 2, metadataImage.width, metadataImage.height);
            textY += metadataImage.height + 2;
          }
        }
        
        // 绘制提示词（如果空间足够）
        if (prompt && textY + 10 < pageHeight - margin - 10) {
          const promptText = prompt.length > 200 ? prompt.substring(0, 200) + '...' : prompt;
          const promptImage = renderTextAsImage(promptText, 7, contentWidth - imageWidth - 8, '#505050');
          if (promptImage.dataUrl && textY + promptImage.height < pageHeight - margin - 10) {
            pdf.addImage(promptImage.dataUrl, 'PNG', textStartX, textY + 5, promptImage.width, promptImage.height);
          }
        }

        currentY += shotHeight;
      }

      // 保存PDF
      const fileName = `${projectTitle}_${new Date().toISOString().slice(0, 10)}.pdf`;
      pdf.save(fileName);
      
      return true;
    } catch (error) {
      console.error('[Export] PDF导出失败:', error);
      throw error;
    }
  }, []);

  /**
   * 导出分镜表为完整文件（包含所有图片的Base64数据）
   * 用于保存和导入，确保图片不丢失
   */
  const exportStoryboardFile = useCallback(async (node: CanvasNode): Promise<boolean> => {
    if (node.type !== 'storyboard-node') {
      throw new Error('节点类型错误');
    }

    const shots = (node.settings?.shots as Array<Record<string, unknown>>) || [];
    if (shots.length === 0) {
      alert(tUi("没有可导出的镜头"));
      return false;
    }

    try {
      // 获取图片数组（支持向后兼容）
      const getImageUrls = (shot: Record<string, unknown>): string[] => {
        if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
          return shot.image_urls as string[];
        }
        if (shot.image_url && typeof shot.image_url === 'string') {
          return [shot.image_url];
        }
        return [];
      };

      // 将 Blob URL 或远程 URL 转换为 Base64
      const convertImageToBase64 = async (url: string): Promise<string> => {
        // 如果已经是 base64，直接返回
        if (url.startsWith('data:')) {
          return url;
        }

        try {
          const response = await fetch(url);
          const blob = await response.blob();
          
          return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = reader.result as string;
              resolve(result);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        } catch (error) {
          console.error('[Export] 图片转换失败:', error);
          // 转换失败时返回原值
          return url;
        }
      };

      // 处理所有镜头，转换图片为 Base64
      const processedShots = await Promise.all(shots.map(async (shot, idx) => {
        const imageUrls = getImageUrls(shot);
        const convertedImageUrls = await Promise.all(
          imageUrls.map(url => convertImageToBase64(url))
        );

        return {
          shot_number: (shot.scene_index as number) || idx + 1,
          shot_size: (shot.shot_size as string) || (shot.camera as string) || '中景',
          description_zh: (shot.description_zh as string) || (shot.description as string) || '',
          description_en: (shot.description_en as string) || '',
          prompt: (shot.prompt as string) || '',
          image_url: convertedImageUrls[0] || '', // 向后兼容：第一张图片
          ...(convertedImageUrls.length > 1 ? { image_urls: convertedImageUrls } : {}), // 多图时添加image_urls字段
          time_range: (shot.time_range as string) || '',
          camera: (shot.camera as string) || '',
          camera_angle: (shot.camera_angle as string) || '',
          tags: (shot.tags as string[]) || [],
          dialogue: (shot.dialogue as string) || '',
          character: (shot.character as string) || '',
          model: (shot.model as string) || 'sora-2',
          ratio: (shot.ratio as string) || '16:9',
          duration: (shot.duration as string) || '15s',
          resolution: (shot.resolution as string) || '1080P'
        };
      }));

      // 获取布局规格（如果有）
      const layoutSpec = (node.settings?.layout_specification as string) || 
                         (node.settings?.jsonData ? 
                           (() => {
                             try {
                               const parsed = JSON.parse(node.settings.jsonData as string);
                               return parsed?.layout_specification;
                             } catch {
                               return undefined;
                             }
                           })() : 
                           undefined);

      const exportData: ExportData = {
        version: '2.0', // 版本号升级，表示包含完整图片数据
        projectTitle: (node.settings?.projectTitle as string) || '分镜表',
        exportedAt: new Date().toISOString(),
        total_shots: processedShots.length,
        ...(layoutSpec ? { layout_specification: layoutSpec } : {}),
        shots: processedShots
      };

      // 创建下载 - 安全序列化
      let jsonString: string;
      try {
        jsonString = JSON.stringify(exportData, null, 2);
      } catch (err) {
        if (err instanceof RangeError && err.message.includes('Invalid string length')) {
          console.warn('数据过大，使用紧凑格式');
          jsonString = JSON.stringify(exportData);
        } else {
          throw err;
        }
      }
      
      const blob = new Blob([jsonString], { 
        type: 'application/json' 
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${exportData.projectTitle}_完整版_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      return true;
    } catch (error) {
      console.error('[Export] 文件导出失败:', error);
      throw error;
    }
  }, []);

  /**
   * 从文件导入分镜表（支持Base64图片）
   * 返回导入的shots数据，由调用者更新节点
   */
  const importStoryboardFile = useCallback(async (file: File): Promise<Array<Record<string, unknown>>> => {
    try {
      const text = await file.text();
      const importData = JSON.parse(text) as ExportData;

      if (!importData.shots || !Array.isArray(importData.shots)) {
        throw new Error('无效的分镜表文件格式');
      }

      // 将 Base64 转换为 Blob URL（用于显示）
      const convertBase64ToBlobUrl = async (base64: string): Promise<string> => {
        if (!base64 || typeof base64 !== 'string') {
          return '';
        }
        
        if (!base64.startsWith('data:')) {
          // 如果不是 data URL，直接返回（可能是远程URL或已经是blob URL）
          return base64;
        }
        
        try {
          // 验证 Base64 格式
          if (!base64.includes(',')) {
            console.warn('[Import] 无效的 Base64 格式，缺少逗号分隔符');
            return base64;
          }
          
          const response = await fetch(base64);
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          
          const blob = await response.blob();
          if (!blob || blob.size === 0) {
            throw new Error('Blob 为空或无效');
          }
          
          // 直接创建 Blob URL，不进行验证（验证会太慢且可能导致问题）
          const blobUrl = URL.createObjectURL(blob);
          return blobUrl;
        } catch (error) {
          console.error('[Import] Base64转换失败:', error, 'Base64长度:', base64.length);
          // 转换失败时保留base64，让组件自己处理
          return base64;
        }
      };

      // 处理所有镜头，转换图片为 Blob URL
      const importedShots = await Promise.all(importData.shots.map(async (shot, idx) => {
        const imageUrls = shot.image_urls || (shot.image_url ? [shot.image_url] : []);
        const convertedImageUrls = await Promise.all(
          imageUrls.map(url => convertBase64ToBlobUrl(url))
        );

        return {
          id: `imported-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`,
          scene_index: shot.shot_number || idx + 1,
          description_zh: shot.description_zh || '',
          description_en: shot.description_en || '',
          prompt: shot.prompt || '',
          image_url: convertedImageUrls[0] || '',
          ...(convertedImageUrls.length > 1 ? { image_urls: convertedImageUrls } : {}),
          time_range: shot.time_range || '',
          camera: shot.camera || '',
          camera_angle: shot.camera_angle || '',
          tags: shot.tags || [],
          dialogue: shot.dialogue || '',
          character: shot.character || '',
          model: shot.model || 'sora-2',
          ratio: shot.ratio || '16:9',
          duration: shot.duration || '15s',
          resolution: shot.resolution || '1080P',
          shot_size: shot.shot_size || '',
          status: 'draft' as const
        };
      }));

      return importedShots;
    } catch (error) {
      console.error('[Import] 文件导入失败:', error);
      throw error;
    }
  }, []);

  return { 
    exportStoryboardJSON,
    exportStoryboardCSV,
    exportStoryboardPDF,
    exportStoryboardFile,
    importStoryboardFile
  };
};
