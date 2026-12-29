import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
/**
 * CreateKlingSubjectModal - 创建可灵主体弹窗
 * 根据参考图实现的表单
 */

import React, { useState, useRef } from 'react';
import { X, Upload, Sparkles, Image as ImageIcon } from 'lucide-react';
import type { KlingSubject, HistoryItem } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { generateId } from '../../utils/helpers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CreateKlingSubjectModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    history: HistoryItem[];
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    chatModel: string;
    onSetChatModel: (model: string) => void;
    onSetKlingSubjectLibrary: React.Dispatch<React.SetStateAction<KlingSubject[]>>;
    klingSubjectLibrary: KlingSubject[]; // 添加主体库用于选择基础主体
    onShowToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}

const SUBJECT_TYPES = ['人物', '动物', '物品', '建筑', '场景', '其他'];

export const CreateKlingSubjectModal: React.FC<CreateKlingSubjectModalProps> = ({
    isOpen,
    onClose,
    isDark,
    history,
    apiConfigs,
    globalApiKey,
    chatModel,
    onSetChatModel,
    onSetKlingSubjectLibrary,
    klingSubjectLibrary,
    onShowToast,
}) => {
    useUiLanguage();
    const [mainImage, setMainImage] = useState<string>('');
    const [auxiliaryImages, setAuxiliaryImages] = useState<string[]>([]);
    const [name, setName] = useState('');
    const [type, setType] = useState('');
    const [description, setDescription] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [showSuccessAnimation, setShowSuccessAnimation] = useState(false);
    const [isGeneratingDescription, setIsGeneratingDescription] = useState(false);
    const [selectedBaseSubjects, setSelectedBaseSubjects] = useState<string[]>([]); // 选择的基础主体（用于标签主体）
    
    // 历史记录选择器状态
    const [showMainImageHistory, setShowMainImageHistory] = useState(false);
    const [showAuxiliaryImageHistory, setShowAuxiliaryImageHistory] = useState(false);
    
    // 拖拽状态
    const [isDraggingMain, setIsDraggingMain] = useState(false);
    const [isDraggingAuxiliary, setIsDraggingAuxiliary] = useState(false);
    
    const mainImageInputRef = useRef<HTMLInputElement>(null);
    const auxiliaryImagesInputRef = useRef<HTMLInputElement>(null);

    if (!isOpen) return null;

    // 获取历史记录中的图片
    const imageHistory = history.filter(h => h.type === 'image' && h.status === 'completed' && h.url);

    // 处理主参考图上传
    const handleMainImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setMainImage(reader.result as string);
            };
            reader.readAsDataURL(file);
        }
    };

    // 从历史记录选择主参考图
    const handleSelectMainImageFromHistory = (url: string) => {
        setMainImage(url);
        setShowMainImageHistory(false);
    };

    // 处理主参考图拖拽
    const handleMainImageDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingMain(true);
    };

    const handleMainImageDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingMain(false);
    };

    const handleMainImageDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingMain(false);

        const file = e.dataTransfer.files?.[0];
        if (file && file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setMainImage(reader.result as string);
            };
            reader.readAsDataURL(file);
        }
    };

    // 处理其他视角图上传
    const handleAuxiliaryImagesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (files.length + auxiliaryImages.length > 3) {
            onShowToast('warning', '最多只能上传 3 张其他视角图');
            return;
        }
        
        files.forEach(file => {
            const reader = new FileReader();
            reader.onloadend = () => {
                setAuxiliaryImages(prev => [...prev, reader.result as string]);
            };
            reader.readAsDataURL(file);
        });
    };

    // 从历史记录选择辅助图
    const handleSelectAuxiliaryImageFromHistory = (url: string) => {
        if (auxiliaryImages.length >= 3) {
            onShowToast('warning', '最多只能上传 3 张其他视角图');
            return;
        }
        setAuxiliaryImages(prev => [...prev, url]);
        setShowAuxiliaryImageHistory(false);
    };

    // 处理辅助图拖拽
    const handleAuxiliaryImageDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingAuxiliary(true);
    };

    const handleAuxiliaryImageDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingAuxiliary(false);
    };

    const handleAuxiliaryImageDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingAuxiliary(false);

        const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
        if (files.length + auxiliaryImages.length > 3) {
            onShowToast('warning', '最多只能上传 3 张其他视角图');
            return;
        }

        files.forEach(file => {
            const reader = new FileReader();
            reader.onloadend = () => {
                setAuxiliaryImages(prev => [...prev, reader.result as string]);
            };
            reader.readAsDataURL(file);
        });
    };

    // 删除辅助图片
    const handleRemoveAuxiliaryImage = (index: number) => {
        setAuxiliaryImages(prev => prev.filter((_, i) => i !== index));
    };

    // 智能描述（调用 AI 模型）
    const handleSmartDescription = async () => {
        if (!mainImage) {
            onShowToast('warning', '请先上传主参考图');
            return;
        }
        
        setIsGeneratingDescription(true);
        
        try {
            // 获取当前选择的聊天模型配置
            const selectedConfig = apiConfigs.find(c => c.id === chatModel);
            if (!selectedConfig) {
                onShowToast('error', '未找到选择的模型配置');
                setIsGeneratingDescription(false);
                return;
            }
            
            const apiKey = resolveModelConfigApiKey(selectedConfig, globalApiKey);
            if (!apiKey) {
                onShowToast('error', '请先配置 API Key');
                setIsGeneratingDescription(false);
                return;
            }
            
            // 构造请求
            const baseUrl = (selectedConfig.url || 'https://api.openai.com').replace(/\/+$/, '');
            const endpoint = `${baseUrl}/v1/chat/completions`;
            
            const systemPrompt = `你是一个专业的图像描述助手。请根据用户上传的图片，生成简洁准确的主体描述。
描述要求：
1. 描述主体的核心特征，如「一个穿着金色耳环的短发女孩」
2. 可以描述希望保留的细节，如「佩戴着金色耳环」
3. 可以描述想要突破的特征，如「不要脸上的痣」
4. 不超过 100 字
5. 使用中文
6. 直接输出描述内容，不要添加任何前缀或解释`;

            const userPrompt = `请描述这张图片中的主体${name ? `（名称：${name}）` : ''}${type ? `（类型：${type}）` : ''}。`;
            
            // 构造消息
            const messages = [
                { role: 'system', content: systemPrompt },
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: userPrompt },
                        { type: 'image_url', image_url: { url: mainImage } }
                    ]
                }
            ];
            
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: selectedConfig.modelName || 'gpt-5.5',
                    messages,
                    max_tokens: 200,
                    temperature: 0.7
                })
            });
            
            if (!response.ok) {
                const errorText = await response.text();
                console.error('AI 描述生成失败:', errorText);
                throw new Error(`API 错误 (${response.status}): ${errorText}`);
            }
            
            const data = await response.json();
            const generatedDescription = data.choices?.[0]?.message?.content?.trim();
            
            if (generatedDescription) {
                // 限制长度为 100 字
                setDescription(generatedDescription.slice(0, 100));
            } else {
                throw new Error('未能生成描述');
            }
        } catch (error) {
            console.error('智能描述生成失败:', error);
            onShowToast('error', '智能描述生成失败，请重试或手动输入描述');
        } finally {
            setIsGeneratingDescription(false);
        }
    };

    // 提交表单
    const handleSubmit = async () => {
        console.log('[Kling Subject] 点击创建按钮');
        console.log('[Kling Subject] 表单数据:', {
            hasMainImage: !!mainImage,
            auxiliaryImagesCount: auxiliaryImages.length,
            name,
            type,
            description
        });
        
        // 验证必填项
        if (!mainImage) {
            console.log('[Kling Subject] 验证失败: 缺少主参考图');
            onShowToast('warning', '请上传主参考图');
            return;
        }
        if (auxiliaryImages.length === 0) {
            console.log('[Kling Subject] 验证失败: 缺少其他视角图');
            onShowToast('warning', '请至少上传 1 张其他视角图');
            return;
        }
        if (!name.trim()) {
            console.log('[Kling Subject] 验证失败: 缺少主体名称');
            onShowToast('warning', '请输入主体名称');
            return;
        }
        if (name.length > 20) {
            console.log('[Kling Subject] 验证失败: 主体名称过长');
            onShowToast('warning', '主体名称不能超过 20 个字符');
            return;
        }
        if (!type) {
            console.log('[Kling Subject] 验证失败: 缺少标签');
            onShowToast('warning', '请选择标签');
            return;
        }
        if (!description.trim()) {
            console.log('[Kling Subject] 验证失败: 缺少主体描述');
            onShowToast('warning', '请输入主体描述');
            return;
        }
        if (description.length > 100) {
            console.log('[Kling Subject] 验证失败: 主体描述过长');
            onShowToast('warning', '主体描述不能超过 100 个字符');
            return;
        }
        
        console.log('[Kling Subject] 表单验证通过，开始提交');
        setIsSubmitting(true);
        
        try {
            // 获取可灵O1模型配置（第三方 Comfly）
            const klingConfig = apiConfigs.find(c => c.id === 'kling-o1');
            if (!klingConfig) {
                throw new Error('未找到可灵O1模型配置');
            }
            
            const apiKey = klingConfig.key || globalApiKey;
            if (!apiKey) {
                throw new Error('请先配置可灵O1的 API Key');
            }
            
            const baseUrl = (klingConfig.url || 'https://linyunai.net').replace(/\/+$/, '');
            
            // 如果图片是base64格式，需要先上传获取URL
            let mainImageUrl = mainImage;
            let auxiliaryImageUrls = [...auxiliaryImages];
            
            // 检查主参考图是否需要上传
            if (mainImage.startsWith('data:')) {
                console.log('[Kling Subject] 主参考图是base64格式，需要上传');
                try {
                    const uploadResponse = await fetch(`${baseUrl}/mj/submit/upload-discord-images`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            base64Array: [mainImage]
                        })
                    });
                    
                    if (!uploadResponse.ok) {
                        throw new Error(`图片上传失败 (${uploadResponse.status})`);
                    }
                    
                    const uploadResult = await uploadResponse.json();
                    console.log('[Kling Subject] 主参考图上传结果:', uploadResult);
                    
                    if (uploadResult.code === 1 && uploadResult.result && Array.isArray(uploadResult.result)) {
                        mainImageUrl = uploadResult.result[0];
                        console.log('[Kling Subject] 主参考图URL:', mainImageUrl);
                    } else {
                        throw new Error('图片上传失败: ' + (uploadResult.description || '未知错误'));
                    }
                } catch (error) {
                    console.error('[Kling Subject] 主参考图上传失败:', error);
                    throw new Error('主参考图上传失败，请重试');
                }
            }
            
            // 检查辅助图是否需要上传
            const base64AuxiliaryImages = auxiliaryImages.filter(img => img.startsWith('data:'));
            if (base64AuxiliaryImages.length > 0) {
                console.log(`[Kling Subject] ${base64AuxiliaryImages.length} 张辅助图是base64格式，需要上传`);
                try {
                    const uploadResponse = await fetch(`${baseUrl}/mj/submit/upload-discord-images`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            base64Array: base64AuxiliaryImages
                        })
                    });
                    
                    if (!uploadResponse.ok) {
                        throw new Error(`辅助图上传失败 (${uploadResponse.status})`);
                    }
                    
                    const uploadResult = await uploadResponse.json();
                    console.log('[Kling Subject] 辅助图上传结果:', uploadResult);
                    
                    if (uploadResult.code === 1 && uploadResult.result && Array.isArray(uploadResult.result)) {
                        // 替换base64图片为URL
                        let uploadIndex = 0;
                        auxiliaryImageUrls = auxiliaryImages.map(img => {
                            if (img.startsWith('data:')) {
                                return uploadResult.result[uploadIndex++];
                            }
                            return img;
                        });
                        console.log('[Kling Subject] 辅助图URLs:', auxiliaryImageUrls);
                    } else {
                        throw new Error('辅助图上传失败: ' + (uploadResult.description || '未知错误'));
                    }
                } catch (error) {
                    console.error('[Kling Subject] 辅助图上传失败:', error);
                    throw new Error('辅助图上传失败，请重试');
                }
            }
            
            // 构建API请求（按照官方格式）
            const requestBody: Record<string, any> = {
                element_name: name.trim(),
                element_description: description.trim(),
                element_frontal_image: mainImageUrl, // 主参考图URL
                element_refer_list: auxiliaryImageUrls.map(img => ({
                    image_url: img // 其他视角图URL
                }))
            };
            
            // 如果选择了基础主体（用于创建标签主体），添加element_list参数
            if (selectedBaseSubjects.length > 0) {
                // element_id 应该是字符串格式，不要转换为数字（避免大数精度丢失）
                requestBody.element_list = selectedBaseSubjects.map(subjectId => ({
                    element_id: subjectId // 保持字符串格式
                }));
                console.log('[Kling Subject] 创建标签主体，关联基础主体:', selectedBaseSubjects);
            }
            
            console.log('[Kling Subject] 创建主体请求:', {
                endpoint: `${baseUrl}/kling/v1/general/custom-elements`,
                name: requestBody.element_name,
                description: requestBody.element_description,
                mainImageUrl: requestBody.element_frontal_image,
                auxiliaryImagesCount: requestBody.element_refer_list.length,
                hasElementList: !!requestBody.element_list,
                elementListCount: requestBody.element_list?.length || 0
            });
            
            // 调用API
            const response = await fetch(`${baseUrl}/kling/v1/general/custom-elements`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestBody)
            });
            
            if (!response.ok) {
                const errorText = await response.text();
                console.error('[Kling Subject] API错误:', errorText);
                throw new Error(`API错误 (${response.status}): ${errorText}`);
            }
            
            const result = await response.json();
            console.log('[Kling Subject] 创建响应:', result);
            
            // 检查响应格式
            if (result.code !== 0) {
                throw new Error(result.message || '创建主体失败');
            }
            
            // 等待一小段时间，让服务器处理
            console.log('[Kling Subject] 等待服务器处理...');
            await new Promise(resolve => setTimeout(resolve, 1500));
            
            // 查询主体列表，确认主体是否真的创建成功
            console.log('[Kling Subject] 查询主体列表以验证创建结果...');
            const queryResponse = await fetch(`${baseUrl}/kling/v1/general/custom-elements`, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                }
            });
            
            if (!queryResponse.ok) {
                console.warn('[Kling Subject] 查询主体列表失败，使用创建响应中的数据');
                // 如果查询失败，使用创建响应中的数据
                throw new Error('FALLBACK_TO_CREATE_RESPONSE');
            }
            
            // 【关键修复】使用文本方式获取响应，然后手动解析 JSON
            // 这样可以避免 JavaScript 自动将大数字转换导致精度丢失
            const queryText = await queryResponse.text();
            console.log('[Kling Subject] 查询响应文本（前500字符）:', queryText.substring(0, 500));
            
            // 使用正则表达式将 element_id 的数字值转换为字符串
            // 例如：{"element_id": 844934112217047200} -> {"element_id": "844934112217047200"}
            const fixedQueryText = queryText.replace(
                /"element_id"\s*:\s*(\d+)/g,
                '"element_id": "$1"'
            );
            
            const queryResult = JSON.parse(fixedQueryText);
            console.log('[Kling Subject] 查询响应（修复后）:', queryResult);
            
            if (queryResult.code === 0 && Array.isArray(queryResult.data)) {
                // 在查询结果中查找刚创建的主体（按名称匹配）
                const createdSubject = queryResult.data.find(
                    (s: any) => s.element_name === name.trim()
                );
                
                if (createdSubject) {
                    console.log('[Kling Subject] ✅ 验证成功！找到创建的主体:', createdSubject);
                    
                    // 【关键】element_id 现在已经是字符串格式（通过正则修复）
                    const elementId = createdSubject.element_id;
                    
                    console.log('[Kling Subject] 使用查询到的 element_id:', elementId);
                    console.log('[Kling Subject] element_id 类型:', typeof elementId);
                    
                    // 保存到本地状态
                    const newSubject: KlingSubject = {
                        id: elementId,  // 使用字符串格式的 element_id 作为 id
                        name: createdSubject.element_name,
                        type,
                        description: createdSubject.element_description || description.trim(),
                        mainImage: createdSubject.element_frontal_image || mainImageUrl,
                        auxiliaryImages: createdSubject.element_refer_list 
                            ? createdSubject.element_refer_list.map((item: any) => item.image_url || item)
                            : auxiliaryImageUrls,
                        createdAt: new Date().toISOString(),
                        element_id: elementId,  // 保存字符串格式的 element_id
                        ownedBy: createdSubject.owned_by,
                        tagList: createdSubject.tag_list,
                        channel: 'comfly',
                    };
                    
                    console.log('[Kling Subject] 保存的主体数据:', newSubject);
                    
                    onSetKlingSubjectLibrary(prev => [...prev, newSubject]);
                    
                    // 显示成功动画
                    setShowSuccessAnimation(true);
                    
                    // 1秒后关闭弹窗并重置表单
                    setTimeout(() => {
                        onClose();
                        setMainImage('');
                        setAuxiliaryImages([]);
                        setName('');
                        setType('');
                        setDescription('');
                        setSelectedBaseSubjects([]);
                        setShowSuccessAnimation(false);
                    }, 1000);
                    
                    return; // 成功，退出函数
                } else {
                    console.warn('[Kling Subject] ⚠️ 未在查询结果中找到创建的主体');
                    console.log('[Kling Subject] 查询到的所有主体:', queryResult.data.map((s: any) => ({
                        name: s.element_name,
                        id: s.element_id
                    })));
                    // 继续使用创建响应中的数据
                    throw new Error('FALLBACK_TO_CREATE_RESPONSE');
                }
            } else {
                console.warn('[Kling Subject] 查询响应格式不正确');
                throw new Error('FALLBACK_TO_CREATE_RESPONSE');
            }
        } catch (error) {
            // 如果是回退到创建响应的错误，使用创建响应中的数据
            if (error instanceof Error && error.message === 'FALLBACK_TO_CREATE_RESPONSE') {
                console.warn('[Kling Subject] 使用创建响应中的数据（未验证）');
                onShowToast('warning', '主体已创建，但无法验证。请在主体库中查看。');
                
                // 关闭弹窗
                setTimeout(() => {
                    onClose();
                    setMainImage('');
                    setAuxiliaryImages([]);
                    setName('');
                    setType('');
                    setDescription('');
                    setSelectedBaseSubjects([]);
                }, 1000);
            } else {
                console.error('[Kling Subject] 创建主体失败:', error);
                onShowToast('error', `创建主体失败: ${error instanceof Error ? error.message : '未知错误'}`);
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <>
            {/* 半透明背景遮罩 */}
            <div 
                className="fixed inset-0 z-[100]"
                style={{ backgroundColor: 'rgba(0, 0, 0, 0.3)' }}
                onClick={onClose}
            />
            
            {/* 创建主体面板 - 固定在屏幕中心 */}
            <div 
                className={`fixed w-[600px] max-h-[85vh] overflow-y-auto rounded-lg shadow-2xl flex flex-col minimal-scrollbar ${
                    isDark ? 'bg-[#121214] border-zinc-800' : 'bg-white border-zinc-200'
                } border`}
                style={{
                    zIndex: 101,
                    pointerEvents: 'auto',
                    top: '50%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)'
                }}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {/* 成功动画遮罩 */}
                {showSuccessAnimation && (
                    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 rounded-lg backdrop-blur-sm">
                        <div className="text-center">
                            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-green-500 mb-4 animate-bounce">
                                <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                </svg>
                            </div>
                            <div className="text-white text-lg font-bold">
                                {tUi("主体创建成功！")}</div>
                        </div>
                    </div>
                )}
                
                <div className={`p-4 border-b flex justify-between items-center ${
                    isDark ? 'border-zinc-800' : 'border-zinc-200'
                }`}>
                    <h3 className={`font-bold text-sm ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {tUi("创建多图主体")}</h3>
                    <button onClick={onClose}>
                        <X size={16} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                    </button>
                </div>
                
                <div className="p-4 space-y-4">
                    {/* 图片上传区域 */}
                    <div className="grid grid-cols-2 gap-4">
                        {/* 主参考图 */}
                        <div>
                            <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {tUi("添加主要参考图")}</label>
                            <div
                                onDragOver={handleMainImageDragOver}
                                onDragLeave={handleMainImageDragLeave}
                                onDrop={handleMainImageDrop}
                                className={`aspect-square rounded-lg border-2 border-dashed cursor-pointer transition-colors flex flex-col items-center justify-center relative overflow-hidden ${
                                    mainImage
                                        ? 'border-transparent'
                                        : isDraggingMain
                                            ? 'border-zinc-500 bg-zinc-500/10'
                                            : isDark
                                                ? 'border-zinc-700 hover:border-zinc-600 bg-zinc-900'
                                                : 'border-zinc-300 hover:border-zinc-400 bg-zinc-50'
                                }`}
                            >
                                {mainImage ? (
                                    <>
                                        <img 
                                            src={mainImage} 
                                            alt={tUi("主参考图")} 
                                            className="w-full h-full object-contain rounded-lg" 
                                            style={{ maxHeight: '100%', maxWidth: '100%' }}
                                        />
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setMainImage('');
                                            }}
                                            className="absolute top-2 right-2 p-1.5 rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors z-10"
                                        >
                                            <X size={12} />
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <Upload size={32} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                                        <p className={`text-xs mt-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                            {tUi("添加正面图(必填)")}</p>
                                        <div className="flex gap-2 mt-2">
                                            <button
                                                onClick={() => mainImageInputRef.current?.click()}
                                                className={`text-[10px] px-2 py-1 rounded transition-colors ${
                                                    isDark
                                                        ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                                        : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                                                }`}
                                            >
                                                {tUi("本地上传")}</button>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setShowMainImageHistory(!showMainImageHistory);
                                                }}
                                                className={`text-[10px] px-2 py-1 rounded-lg font-medium border transition-colors ${
                                                    isDark
                                                        ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                                        : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
                                                }`}
                                            >
                                                {tUi("从历史选择")}</button>
                                        </div>
                                    </>
                                )}
                            </div>
                            <input
                                ref={mainImageInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={handleMainImageUpload}
                            />
                            
                            {/* 主参考图历史记录选择器 */}
                            {showMainImageHistory && (
                                <div className={`absolute z-50 mt-2 w-64 max-h-80 overflow-y-auto rounded-lg border shadow-xl minimal-scrollbar ${
                                    isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-300'
                                }`}>
                                    <div className={`sticky top-0 p-2 border-b flex justify-between items-center ${
                                        isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-300'
                                    }`}>
                                        <span className={`text-xs font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                            {tUi("选择历史图片")}</span>
                                        <button onClick={() => setShowMainImageHistory(false)}>
                                            <X size={14} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                                        </button>
                                    </div>
                                    {imageHistory.length === 0 ? (
                                        <div className={`p-4 text-xs text-center ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                            {tUi("暂无历史图片")}</div>
                                    ) : (
                                        <div className="grid grid-cols-2 gap-2 p-2">
                                            {imageHistory.map(item => (
                                                <div
                                                    key={item.id}
                                                    onClick={() => handleSelectMainImageFromHistory(item.url)}
                                                    className={`aspect-square rounded overflow-hidden cursor-pointer border-2 transition-colors ${
                                                        isDark
                                                            ? 'border-zinc-800 hover:border-zinc-500'
                                                            : 'border-zinc-200 hover:border-zinc-400'
                                                    }`}
                                                >
                                                    <img
                                                        src={item.url}
                                                        alt={item.prompt || tUi("历史图片")}
                                                        className="w-full h-full object-cover"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        
                        {/* 其他视角图 */}
                        <div>
                            <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {tUi("添加其他视角图")}</label>
                            <div
                                onDragOver={handleAuxiliaryImageDragOver}
                                onDragLeave={handleAuxiliaryImageDragLeave}
                                onDrop={handleAuxiliaryImageDrop}
                                className={`aspect-square rounded-lg border-2 border-dashed cursor-pointer transition-colors flex flex-col items-center justify-center relative overflow-hidden ${
                                    isDraggingAuxiliary
                                        ? 'border-zinc-500 bg-zinc-500/10'
                                        : isDark
                                            ? 'border-zinc-700 hover:border-zinc-600 bg-zinc-900'
                                            : 'border-zinc-300 hover:border-zinc-400 bg-zinc-50'
                                }`}
                            >
                                {auxiliaryImages.length > 0 ? (
                                    <div className="w-full h-full p-2 grid grid-cols-2 gap-2 overflow-hidden">
                                        {auxiliaryImages.map((img, index) => (
                                            <div key={index} className="relative group overflow-hidden rounded">
                                                <img 
                                                    src={img} 
                                                    alt={tUi("辅助图{0}", index + 1)} 
                                                    className="w-full h-full object-contain" 
                                                    style={{ maxHeight: '100%', maxWidth: '100%' }}
                                                />
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleRemoveAuxiliaryImage(index);
                                                    }}
                                                    className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-red-500 text-white opacity-0 group-hover:opacity-100 transition-opacity z-10"
                                                >
                                                    <X size={10} />
                                                </button>
                                            </div>
                                        ))}
                                        {auxiliaryImages.length < 3 && (
                                            <div 
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setShowAuxiliaryImageHistory(!showAuxiliaryImageHistory);
                                                }}
                                                className={`flex items-center justify-center rounded cursor-pointer transition-colors ${
                                                    isDark ? 'bg-zinc-800 hover:bg-zinc-700' : 'bg-zinc-200 hover:bg-zinc-300'
                                                }`}
                                            >
                                                <ImageIcon size={16} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <>
                                        <Upload size={32} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                                        <p className={`text-xs mt-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                            {tUi("添加其他视角图(必填 1 张，上限 3 张)")}</p>
                                        <div className="flex gap-2 mt-2">
                                            <button
                                                onClick={() => auxiliaryImagesInputRef.current?.click()}
                                                className={`text-[10px] px-2 py-1 rounded transition-colors ${
                                                    isDark
                                                        ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                                        : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                                                }`}
                                            >
                                                {tUi("本地上传")}</button>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setShowAuxiliaryImageHistory(!showAuxiliaryImageHistory);
                                                }}
                                                className={`text-[10px] px-2 py-1 rounded-lg font-medium border transition-colors ${
                                                    isDark
                                                        ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                                        : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
                                                }`}
                                            >
                                                {tUi("从历史选择")}</button>
                                        </div>
                                    </>
                                )}
                            </div>
                            <input
                                ref={auxiliaryImagesInputRef}
                                type="file"
                                accept="image/*"
                                multiple
                                className="hidden"
                                onChange={handleAuxiliaryImagesUpload}
                            />
                            
                            {/* 辅助图历史记录选择器 */}
                            {showAuxiliaryImageHistory && (
                                <div className={`absolute z-50 mt-2 w-64 max-h-80 overflow-y-auto rounded-lg border shadow-xl minimal-scrollbar ${
                                    isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-300'
                                }`}>
                                    <div className={`sticky top-0 p-2 border-b flex justify-between items-center ${
                                        isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-300'
                                    }`}>
                                        <span className={`text-xs font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                            {tUi("选择历史图片")}</span>
                                        <button onClick={() => setShowAuxiliaryImageHistory(false)}>
                                            <X size={14} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                                        </button>
                                    </div>
                                    {imageHistory.length === 0 ? (
                                        <div className={`p-4 text-xs text-center ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                            {tUi("暂无历史图片")}</div>
                                    ) : (
                                        <div className="grid grid-cols-2 gap-2 p-2">
                                            {imageHistory.map(item => (
                                                <div
                                                    key={item.id}
                                                    onClick={() => handleSelectAuxiliaryImageFromHistory(item.url)}
                                                    className={`aspect-square rounded overflow-hidden cursor-pointer border-2 transition-colors ${
                                                        isDark
                                                            ? 'border-zinc-800 hover:border-zinc-500'
                                                            : 'border-zinc-200 hover:border-zinc-400'
                                                    }`}
                                                >
                                                    <img
                                                        src={item.url}
                                                        alt={item.prompt || tUi("历史图片")}
                                                        className="w-full h-full object-cover"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                    
                    {/* 主体名称 */}
                    <div>
                        <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("主体名称(必填)")}</label>
                        <div className="relative">
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value.slice(0, 20))}
                                placeholder={tUi("请输入简洁的名称")}
                                className={`w-full px-3 py-2 text-xs rounded border outline-none ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200 placeholder-zinc-600'
                                        : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                }`}
                            />
                            <span className={`absolute right-3 top-2 text-[10px] ${
                                isDark ? 'text-zinc-500' : 'text-zinc-400'
                            }`}>
                                {name.length}/20
                            </span>
                        </div>
                    </div>
                    
                    {/* 标签 */}
                    <div>
                        <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("标签(必选)")}</label>
                        <RoundedSelect isDark={isDark}
                            value={type}
                            onValueChange={(selectedValue) => setType(selectedValue)}
                            className={`w-full px-3 py-2 text-xs rounded border outline-none ${
                                isDark
                                    ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                                    : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                        >
                            <option value="">{tUi("请选择主体类型")}</option>
                            {SUBJECT_TYPES.map(t => (
                                <option key={t} value={t}>{t}</option>
                            ))}
                        </RoundedSelect>
                    </div>
                    
                    {/* 主体描述 */}
                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <label className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {tUi("主体描述(必填)")}</label>
                            {/* 模型选择 */}
                            <RoundedSelect isDark={isDark}
                                value={chatModel}
                                onValueChange={(selectedValue) => onSetChatModel(selectedValue)}
                                className={`text-[10px] px-2 py-1 rounded border outline-none ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                                title={tUi("选择用于智能描述的 AI 模型")}
                            >
                                {apiConfigs
                                    .filter(c => c.type === 'Chat')
                                    .map(config => (
                                        <option key={config.id} value={config.id}>
                                            {config.modelName}
                                        </option>
                                    ))}
                            </RoundedSelect>
                        </div>
                        <div className="relative">
                            <textarea
                                value={description}
                                onChange={(e) => setDescription(e.target.value.slice(0, 100))}
                                placeholder={tUi("请描述主体的核心特征，如「一个穿着金色耳环的短发女孩」；还可以描述希望保留的细节，如「佩戴着金色耳环」；或者描述想要突破的特征，如「不要脸上的痣」。不超过 100 字")}
                                rows={4}
                                className={`w-full px-3 py-2 text-xs rounded border outline-none resize-none ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200 placeholder-zinc-600'
                                        : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                }`}
                            />
                            <div className="flex justify-between items-center mt-1">
                                <button
                                    onClick={handleSmartDescription}
                                    disabled={isGeneratingDescription || !mainImage}
                                    className={`flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg font-medium border transition-colors ${
                                        isGeneratingDescription || !mainImage
                                            ? isDark
                                                ? 'border-zinc-700 bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                                : 'border-transparent bg-zinc-300 text-zinc-500 cursor-not-allowed'
                                            : isDark
                                                ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                                : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
                                    }`}
                                >
                                    {isGeneratingDescription ? (
                                        <>
                                            <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24">
                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                            </svg>
                                            {tUi("生成中...")}</>
                                    ) : (
                                        <>
                                            <Sparkles size={10} />
                                            {tUi("智能描述")}</>
                                    )}
                                </button>
                                <span className={`text-[10px] ${
                                    isDark ? 'text-zinc-500' : 'text-zinc-400'
                                }`}>
                                    {description.length}/100
                                </span>
                            </div>
                        </div>
                    </div>
                    
                    {/* 关联基础主体（可选，用于创建标签主体） */}
                    {type === '物品' && (
                        <div>
                            <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {tUi("关联基础主体（可选）")}</label>
                            <div className={`text-[10px] mb-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("如果这是一个标签主体，可以选择要关联的物品主体")}</div>
                            <div className="max-h-32 overflow-y-auto space-y-1 minimal-scrollbar">
                                {klingSubjectLibrary
                                    .filter(subject => subject.type === '物品' && subject.id !== '') // 只显示已创建的物品主体
                                    .map(subject => (
                                        <label
                                            key={subject.id}
                                            className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer border transition-colors ${
                                                selectedBaseSubjects.includes(subject.id)
                                                    ? isDark
                                                        ? 'border-zinc-500 bg-zinc-800/50'
                                                        : 'border-zinc-900 bg-zinc-100'
                                                    : isDark
                                                        ? 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-700'
                                                        : 'bg-zinc-50 hover:bg-zinc-100 border border-zinc-200'
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={selectedBaseSubjects.includes(subject.id)}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setSelectedBaseSubjects([...selectedBaseSubjects, subject.id]);
                                                    } else {
                                                        setSelectedBaseSubjects(selectedBaseSubjects.filter(id => id !== subject.id));
                                                    }
                                                }}
                                                className="w-3 h-3"
                                            />
                                            {subject.mainImage && (
                                                <img
                                                    src={subject.mainImage}
                                                    alt={subject.name}
                                                    className="w-8 h-8 rounded object-cover"
                                                />
                                            )}
                                            <div className="flex-1">
                                                <div className={`text-xs font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                                    {subject.name}
                                                </div>
                                                {subject.description && (
                                                    <div className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                                        {subject.description.slice(0, 30)}...
                                                    </div>
                                                )}
                                            </div>
                                        </label>
                                    ))}
                                {klingSubjectLibrary.filter(s => s.type === '物品').length === 0 && (
                                    <div className={`text-xs text-center py-4 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {tUi("暂无物品主体可关联")}</div>
                                )}
                            </div>
                        </div>
                    )}
                    
                    {/* 提交按钮 */}
                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            onClick={onClose}
                            className={`px-4 py-2 text-xs rounded transition-colors border ${
                                isDark
                                    ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 border-transparent'
                            }`}
                        >
                            {tUi("取消")}</button>
                        <button
                            onClick={(e) => {
                                console.log('[Kling Subject] 创建按钮被点击');
                                e.preventDefault();
                                e.stopPropagation();
                                handleSubmit();
                            }}
                            disabled={isSubmitting}
                            className={`px-4 py-2 text-xs font-medium rounded-lg transition-all transform active:scale-95 border ${
                                isSubmitting
                                    ? isDark
                                        ? 'border-zinc-600 bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                        : 'border-zinc-300 bg-zinc-300 text-zinc-500 cursor-not-allowed'
                                    : isDark
                                        ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                        : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
                            }`}
                        >
                            {isSubmitting ? (
                                <span className="flex items-center gap-2">
                                    <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    {tUi("创建中...")}</span>
                            ) : tUi("创建")}
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
};

export default CreateKlingSubjectModal;
