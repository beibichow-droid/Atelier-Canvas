import { useState } from 'react';
import type { ApiConfig } from '../../../config/api.types';
import { matchAsyncMediaExamples, type AsyncMediaExamples } from '../../../features/apiAccess/asyncMediaExamples';
import { tUi } from '../../../i18n/uiLanguage';

export function AsyncMediaExamplesFields({ config, inputClass, update }: { config: ApiConfig; inputClass: string; update: (patch: Partial<ApiConfig>) => void }) {
    const image = config.type === 'Image';
    const media = image ? '图片' : '视频';
    const [examples, setExamples] = useState<AsyncMediaExamples>({ submitResponse: '', queryRequest: '', queryResponse: '' });
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const field = (key: keyof AsyncMediaExamples, label: string, placeholder: string) => <label className="block space-y-1 text-sm">
        <span>{tUi(label)}</span><textarea aria-label={tUi(label)} className={`${inputClass} font-mono text-xs`} rows={2}
            placeholder={placeholder} value={examples[key] || ''} onChange={event => { setExamples(current => ({ ...current, [key]: event.target.value })); setError(''); setNotice(''); }} />
    </label>;
    return <details className="rounded-lg border border-zinc-500/30 p-3" aria-label={tUi(`${media}异步示例适配`)}>
        <summary className="cursor-pointer text-sm">{tUi(`按${media}异步示例匹配提交、查询与结果`)}</summary>
        <div className="mt-3 space-y-3">
            <p className="text-xs opacity-65">{tUi('先导入上方提交请求，再粘贴以下示例。任务 ID 会替换为实际提交返回的值，查询地址保留当前站点与路径。')}</p>
            {image && <p className="text-xs opacity-65">{tUi('图片结果支持单图、多图 URL、Base64 和原生图片数据字段。')}</p>}
            {field('submitResponse', '提交响应 JSON', '{"data":{"task_id":"example-task"}}')}
            {field('queryRequest', '查询请求示例（cURL 或 URL）', 'curl https://api.example.com/tasks/example-task')}
            {field('queryResponse', '查询成功响应 JSON', image ? '{"data":{"status":"completed","images":[{"url":"https://cdn.example.com/image.png"}]}}' : '{"data":{"status":"completed","video_url":"https://cdn.example.com/video.mp4"}}')}
            {field('failureResponse', '查询失败响应 JSON（可选）', '{"data":{"status":"failed","error":{"message":"reason"}}}')}
            <details><summary className="cursor-pointer text-xs">{tUi('完成后还需单独取回结果（可选）')}</summary><div className="mt-2 space-y-2">
                {field('resultRequest', '结果请求示例（cURL 或 URL）', 'https://api.example.com/tasks/example-task/result')}
                {field('resultResponse', '独立结果响应 JSON', image ? '{"images":[{"url":"https://cdn.example.com/image.png"}]}' : '{"video":{"url":"https://cdn.example.com/video.mp4"}}')}
            </div></details>
            <button type="button" className="rounded-lg border border-zinc-500 px-3 py-1.5 text-xs" onClick={() => {
                try { const next = matchAsyncMediaExamples(config, examples); update(next); setError(''); setNotice('已匹配提交、查询及结果字段，请核对下方设置后保存。'); }
                catch (cause) { setError((cause as Error).message); }
            }}>{tUi(`匹配异步${media}字段`)}</button>
            {error && <p role="alert" className="text-xs text-red-400">{tUi(error)}</p>}
            {notice && <p role="status" className="text-xs opacity-75">{tUi(notice)}</p>}
        </div>
    </details>;
}
