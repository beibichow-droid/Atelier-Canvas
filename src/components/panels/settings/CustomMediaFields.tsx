import { useState } from 'react';
import type { ApiConfig } from '../../../config/api.types';
import { CANVAS_API_VALUES, type CustomMediaProtocol } from '../../../config/customMediaProtocol';
import { importCustomMediaExample } from '../../../config/customMediaImport';
import { CustomModelSelect, type CustomModelSelectState } from './CustomModelSelect';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { AsyncMediaExamplesFields } from './AsyncMediaExamplesFields';
import { resolveCustomVideoControls } from '../../../config/customVideoControls';
import { CustomSizeMappingCard } from './CustomSizeMappingCard';


type Props = { config: ApiConfig; inputClass: string; dropdown: CustomModelSelectState; update: (patch: Partial<ApiConfig>) => void };
const canvasValueOptions = [{ value: 'fixed', label: '固定值' }, ...Object.entries(CANVAS_API_VALUES)
    .filter(([value]) => !value.startsWith('$taskId')).map(([value, label]) => ({ value, label }))];
const split = (s: string) => s.split(/[,，\s]+/).filter(Boolean);
const jsonObject = (text: string): Record<string, any> => {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请填写 JSON 对象');
    return value;
};
const validateJson = (element: HTMLTextAreaElement) => {
    try { jsonObject(element.value); element.setCustomValidity(''); }
    catch { element.setCustomValidity('请填写有效的 JSON 对象'); }
};

export function CustomMediaFields({ config, inputClass: input, dropdown, update }: Props) {
    useUiLanguage();
    const protocol = config.customProtocol!;
    const referenceTokens = JSON.stringify(protocol.body);
    const hasReferences = /"\$(images|firstImage|lastImage|imageParts|videos|audios)"/.test(referenceTokens);
    const videoReferenceMode = /"\$(images|videos|audios)"/.test(referenceTokens) ? '全能参考'
        : referenceTokens.includes('"$lastImage"') ? '首尾帧' : '首帧生视频';
    const [example, setExample] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [responseExample, setResponseExample] = useState('');
    const [bodyJson, setBodyJson] = useState<string | null>(null);
    const patch = (value: Partial<CustomMediaProtocol>) => update({ customProtocol: { ...protocol, ...value } });
    const field = (name: string, value: unknown) => patch({ body: { ...protocol.body, [name]: value } });
    const poll = (value: Partial<NonNullable<CustomMediaProtocol['poll']>>) => patch({ poll: { ...protocol.poll!, ...value } });
    const recognizeResponse = () => {
        try {
            const data = JSON.parse(responseExample); const paths: { path: string; key: string; value: unknown }[] = [];
            const walk = (v: unknown, path: string, key: string, depth = 0) => {
                if (depth > 12) return;
                if (Array.isArray(v)) v.slice(0, 1).forEach((x) => walk(x, `${path}.*`, key, depth + 1));
                else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, path ? `${path}.${k}` : k, k, depth + 1));
                else paths.push({ path, key, value: v });
            };
            walk(data, '', '');
            const urls = paths.filter((v) => typeof v.value === 'string' && /^https?:\/\//.test(v.value) && /url|image|video|output|result/i.test(v.path));
            const task = paths.find((v) => /^(task_id|taskId|request_id|id)$/.test(v.key));
            const status = paths.find((v) => /^(status|state)$/.test(v.key));
            const b64 = paths.filter((v) => /^(b64_json|base64)$/.test(v.key) || /\.inline(?:Data|_data)\.data$/.test(v.path));
            patch({ ...(urls.length ? { resultPaths: urls.map((v) => v.path) } : {}),
                ...(b64.length && config.type === 'Image' ? { base64Paths: b64.map((v) => v.path) } : {}),
                ...(protocol.poll ? { poll: { ...protocol.poll, ...(task ? { taskIdPath: task.path } : {}), ...(status ? { statusPath: status.path } : {}) } } : {}) });
            setResponseExample(''); setError('');
            setNotice(urls.length || b64.length ? '已填入识别到的结果字段，请核对；查询地址和状态值仍以服务商文档为准。' : '示例中没有结果地址。已识别到的任务字段已填入，请补充成功时的图片或视频响应。');
        } catch { setError('响应示例不是有效 JSON'); }
    };
    return <div className="space-y-4">
        <div className="space-y-2 rounded-xl border border-zinc-500/30 p-3">
            <label className="block text-sm" htmlFor="custom-api-example">{tUi("粘贴接口示例（cURL 或请求体 JSON）")}</label>
            <textarea id="custom-api-example" className={`${input} font-mono text-xs`} rows={3} value={example} onChange={(e) => setExample(e.target.value)} />
            <button type="button" className="rounded-lg border border-zinc-500 px-3 py-1.5 text-xs" onClick={() => {
                try {
                    const parsed = importCustomMediaExample(example, protocol);
                    update({ customProtocol: { ...parsed.protocol, ...(config.type === 'Video' ? { base64Paths: [] } : {}) },
                        ...(parsed.url ? { url: parsed.url } : {}), ...(parsed.modelName ? { modelName: parsed.modelName } : {}),
                        ...(config.apiProviderId && (parsed.url || parsed.key) ? { inheritProviderConnection: false } : {}),
                        ...(parsed.key ? { key: parsed.key, savedApiKeyId: undefined } : {}),
                        ...(parsed.resolution ? { resolutions: [parsed.resolution] } : {}), ...(parsed.duration ? { durations: [parsed.duration] } : {}) });
                    setExample(''); setBodyJson(null); setError(''); setNotice(JSON.stringify(parsed.protocol.body).includes('"$imageParts"') ? '已识别 Gemini 原生生图：模型 ID、提示词、全部参考图及返回图片字段已填入，请核对地址和认证方式。' : '已识别请求。请核对参数对应关系；异步接口还需展开下方设置查询地址。');
                } catch (e) { setError(e instanceof Error ? e.message : '无法解析示例'); }
            }}>{tUi("识别并填入")}</button>
            <p className="text-xs opacity-60">{tUi("只在本机解析示例，不执行 cURL，不会发起生成或读取其中的本地文件。")}</p>
        </div>
        {notice && <p role="status" className="text-xs opacity-75">{notice}</p>}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <p className={`text-xs leading-relaxed ${hasReferences ? 'opacity-65' : 'text-amber-500'}`} role="status">{config.type === 'Video'
            ? hasReferences ? tUi('已识别{0}映射，生成时使用画布实际素材替换示例地址。', videoReferenceMode)
                : tUi('尚未配置参考素材：文生视频可用；图生视频请粘贴含首帧、首尾帧或全能参考素材的接口示例。')
            : hasReferences ? tUi("已配置参考图映射，生成时会读取画布中的参考图。") : tUi("尚未配置参考图：纯文本生成可用；图生图请粘贴含图片的接口示例，或选择 Gemini 原生生图模板。")}</p>
        {config.type === 'Video' && hasReferences && <p className="text-xs opacity-65">{tUi(resolveCustomVideoControls(protocol).options.length === 3
            ? '可在画布「生成参数」中直接切换首帧、首尾帧和全能参考，无需重新粘贴示例；音频和扩写按示例字段显示。'
            : videoReferenceMode === '全能参考'
            ? '按示例中的素材类型传入全部参考图、视频或音频；没有连接的类型会省略。需要其他类型时，请粘贴包含该类型的示例。'
            : videoReferenceMode === '首尾帧' ? '首尾帧端口优先；未连接专用端口时，按参考图顺序使用第 1、2 张。'
                : '首帧端口优先；未连接专用端口时，使用第 1 张参考图。')}</p>}
        {(config.type === 'Image' || config.type === 'Video') && <CustomSizeMappingCard config={config} inputClass={input} update={update} />}
        <details className="rounded-xl border border-zinc-500/30 p-3"><summary className="cursor-pointer text-sm">{tUi("请求地址与参数对应（")}{Object.keys(protocol.body).length}{tUi(" 项）")}</summary><div className="mt-3 space-y-3">
        <label className="block space-y-1 text-sm"><span>{tUi("提交路径")}</span><input aria-label={tUi("提交路径")} className={input} value={protocol.path} onChange={(e) => patch({ path: e.target.value })} placeholder="/v1/image/generations" /><small className="opacity-65">{tUi("路径中的 {model} 使用上方模型 ID，与显示名称无关。")}</small></label>
        <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 text-sm"><span>{tUi("请求格式")}</span><CustomModelSelect label={tUi("请求格式")} {...dropdown} value={protocol.format} onSelect={(value) => patch({ format: value as 'json' | 'multipart' })} options={[{ value: 'json', label: 'JSON' }, { value: 'multipart', label: '文件表单（multipart）' }]} /></div>
            <div className="space-y-1 text-sm"><span>{tUi("参考图传递")}</span><CustomModelSelect label={tUi("参考图传递")} {...dropdown} disabled={protocol.format === 'multipart'} value={protocol.referenceMode} onSelect={(value) => patch({ referenceMode: value as 'url' | 'dataUrl' })} options={[{ value: 'url', label: 'URL（本地图片沿用 OSS 上传）' }, { value: 'dataUrl', label: 'Base64 Data URL' }]} /></div>
        </div>
        {/\/images\/generations(?:\?|$)/.test(protocol.path) && <div className="space-y-1 text-sm"><span>{tUi("参考图接口")}</span><CustomModelSelect label={tUi("参考图接口")} {...dropdown} value={protocol.imageEditRoute || 'auto'} onSelect={(value) => patch({ imageEditRoute: value === 'auto' ? undefined : value as 'edits' | 'generations' })} options={[{ value: 'auto', label: '自动（按模型选择，网关报错时改走另一个接口）' }, { value: 'edits', label: '连参考图时改走 /images/edits（文件表单）' }, { value: 'generations', label: '始终使用 /images/generations' }]} /><small className="opacity-65">{tUi("连了参考图时使用的接口；文生图始终使用上方提交路径。")}</small></div>}
        <div className="space-y-2">
            <p className="text-sm">{tUi("接口参数对应画布")}</p>
            <p className="text-xs opacity-60">{tUi("右侧选择画布值；其他参数保留示例中的固定值。嵌套对象可在高级设置中编辑。")}</p>
            {Object.entries(protocol.body).map(([name, value]) => {
                const bound = typeof value === 'string' && Object.prototype.hasOwnProperty.call(CANVAS_API_VALUES, value);
                return <div key={name} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_24px] items-start gap-2">
                    <span className="truncate pt-2 font-mono text-xs" title={name}>{name}</span>
                    <div className="space-y-1"><CustomModelSelect label={tUi("{0} 对应画布", name)}
                        value={bound ? String(value) : 'fixed'} options={canvasValueOptions} {...dropdown}
                        onSelect={(value) => field(name, value === 'fixed' ? '' : value)} />
                    {!bound && <input aria-label={tUi("{0} 固定值", name)} className={input} defaultValue={typeof value === 'string' ? value : JSON.stringify(value)} key={JSON.stringify(value)} onBlur={(e) => { try { field(name, JSON.parse(e.target.value)); } catch { field(name, e.target.value); } }} />}</div>
                    <button type="button" className="pt-2" aria-label={tUi("删除参数 {0}", name)} onClick={() => patch({ body: Object.fromEntries(Object.entries(protocol.body).filter(([k]) => k !== name)) })}>×</button>
                </div>;
            })}
            <input aria-label={tUi("添加接口参数")} placeholder={tUi("输入新字段名，按 Enter 添加")} className={input} onKeyDown={(e) => {
                if (e.key !== 'Enter') return; e.preventDefault(); const name = e.currentTarget.value.trim();
                if (!name || ['__proto__', 'constructor', 'prototype'].includes(name)) return;
                field(name, ''); e.currentTarget.value = '';
            }} />
        </div>
        </div></details>
        <details className="rounded-xl border border-zinc-500/30 p-3" open={!!protocol.poll}>
            <summary className="cursor-pointer text-sm">{tUi("任务查询与返回结果")}</summary>
            <div className="mt-3 space-y-3">
                {(config.type === 'Image' || config.type === 'Video') && <AsyncMediaExamplesFields config={config} inputClass={input} update={update} />}
                <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!protocol.poll} onChange={(e) => patch({ poll: e.target.checked ? { path: '', method: 'GET', taskIdPath: 'data.id', statusPath: 'data.status', successValues: ['SUCCESS', 'completed', 'succeeded'], failureValues: ['FAILED', 'FAILURE', 'error', 'cancelled'] } : undefined })} />{tUi("先返回任务 ID，再查询结果（异步）")}</label>
                {protocol.poll && <>
                    <label className="block space-y-1 text-sm"><span>{tUi("查询路径（任务 ID 用 ")}{'{id}'}）</span><input className={input} value={protocol.poll.path} onChange={(e) => poll({ path: e.target.value })} placeholder="/v1/image/generations/{id}" /></label>
                    <div className="space-y-1 text-sm"><span>{tUi("查询方式")}</span><CustomModelSelect label={tUi("查询方式")} {...dropdown} value={protocol.poll.method} onSelect={(value) => poll({ method: value as 'GET' | 'POST' })} options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} /></div>
                    {(['taskIdPath', 'statusPath'] as const).map((key) => <label className="block space-y-1 text-sm" key={key}><span>{key === 'taskIdPath' ? tUi("提交返回的任务 ID 字段") : tUi("查询返回的状态字段")}</span><input className={input} value={protocol.poll![key]} onChange={(e) => poll({ [key]: e.target.value })} /></label>)}
                    {(['successValues', 'failureValues'] as const).map((key) => <label className="block space-y-1 text-sm" key={key}><span>{key === 'successValues' ? tUi("成功状态值") : tUi("失败状态值")}</span><input key={`${key}:${protocol.poll![key].join(',')}`} className={input} defaultValue={protocol.poll![key].join(', ')} onBlur={(e) => poll({ [key]: split(e.target.value) })} /></label>)}
                    <label className="block space-y-1 text-sm"><span>{tUi('查询进度字段（可选）')}</span><input aria-label={tUi('查询进度字段（可选）')} className={input} value={protocol.poll.progressPath || ''} onChange={event => poll({ progressPath: event.target.value || undefined })} /></label>
                    <label className="flex gap-2 text-xs"><input type="checkbox" checked={!!protocol.poll.successOnResult} onChange={event => poll({ successOnResult: event.target.checked })} />{tUi(config.type === 'Image' ? '无状态字段时，以返回图片地址或 Base64 判断完成' : '无状态字段时，以返回视频地址判断完成')}</label>
                    <label className="flex gap-2 text-xs"><input type="checkbox" checked={!!protocol.poll.result} onChange={event => poll({ result: event.target.checked ? { path: '', method: 'GET' } : undefined })} />{tUi('状态成功后，再查询结果接口')}</label>
                    {protocol.poll.result && <div className="space-y-2 border-l border-zinc-500/30 pl-3">
                        <label className="block text-sm"><span>{tUi('结果查询路径（任务 ID 用 {id}）')}</span><input aria-label={tUi('结果查询路径')} className={input} value={protocol.poll.result.path} onChange={event => poll({ result: { ...protocol.poll!.result!, path: event.target.value } })} /></label>
                        <CustomModelSelect {...dropdown} label={tUi('结果查询方式')} value={protocol.poll.result.method} options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} onSelect={method => poll({ result: { ...protocol.poll!.result!, method: method as 'GET' | 'POST' } })} />
                        {protocol.poll.result.method === 'POST' && <label className="block text-xs"><span>{tUi('结果查询请求体 JSON')}</span><textarea aria-label={tUi('结果查询请求体 JSON')} className={input} rows={2} key={JSON.stringify(protocol.poll.result.body)} defaultValue={JSON.stringify(protocol.poll.result.body || { id: '$taskId' })} onChange={event => validateJson(event.currentTarget)} onBlur={event => { try { poll({ result: { ...protocol.poll!.result!, body: jsonObject(event.target.value) } }); } catch { setError('结果查询请求体须为 JSON 对象'); } }} /></label>}
                    </div>}
                </>}
                <label className="block space-y-1 text-sm"><span>{tUi("结果地址字段（多项用逗号分隔）")}</span><input className={input} key={protocol.resultPaths.join(',')} defaultValue={protocol.resultPaths.join(', ')} onBlur={(e) => patch({ resultPaths: split(e.target.value) })} placeholder="data.images.*.url" /></label>
                {config.type === 'Image' && <label className="block space-y-1 text-sm"><span>{tUi("Base64 图片字段（可选）")}</span><input key={protocol.base64Paths?.join(',')} className={input} defaultValue={protocol.base64Paths?.join(', ') || ''} onBlur={(e) => patch({ base64Paths: split(e.target.value) })} /></label>}
                <label className="block space-y-1 text-sm"><span>{tUi("失败原因字段")}</span><input className={input} value={protocol.errorPath || ''} onChange={(e) => patch({ errorPath: e.target.value })} /></label>
                <label className="block space-y-1 text-sm"><span>{tUi("粘贴响应 JSON 帮助识别字段")}</span><textarea rows={3} className={input} value={responseExample} onChange={(e) => setResponseExample(e.target.value)} /></label>
                <button type="button" className="text-sm underline" onClick={recognizeResponse}>{tUi("识别响应字段")}</button>
            </div>
        </details>
        <details className="rounded-xl border border-zinc-500/30 p-3"><summary className="cursor-pointer text-sm">{tUi(config.type === 'Video' ? "时长、认证与高级设置" : "认证与高级设置")}</summary><div className="mt-3 space-y-3">
            {config.type === 'Video' && <label className="block space-y-1 text-sm"><span>{tUi("画布时长选项")}</span><input key={config.durations?.join(',')} className={input} defaultValue={config.durations?.join(', ') || ''} placeholder="自适应, 1, 2, 3s, 20s" onBlur={(e) => update({ durations: split(e.target.value) })} /><small className="opacity-65">{tUi("支持数字秒、带 s 的时长和 auto、自适应等取值，多项用逗号分隔。")}</small></label>}
            <div className="space-y-1 text-sm"><span>{tUi("认证方式")}</span><CustomModelSelect label={tUi("认证方式")} {...dropdown} value={protocol.auth} onSelect={(value) => patch({ auth: value as CustomMediaProtocol['auth'] })} options={[{ value: 'bearer', label: 'Bearer Key' }, { value: 'key', label: 'Fal Key' }, { value: 'header', label: '自定义 Key Header' }, { value: 'none', label: '无需认证' }]} /></div>
            {protocol.auth === 'header' && <label className="block space-y-1 text-sm"><span>{tUi("认证 Header 名称")}</span><input className={input} value={protocol.authHeader || ''} placeholder="x-api-key" onChange={(e) => patch({ authHeader: e.target.value })} /></label>}
            <label className="block space-y-1 text-sm"><span>{tUi("附加 Headers（JSON）")}</span><textarea key={JSON.stringify(protocol.headers)} className={input} rows={2} defaultValue={JSON.stringify(protocol.headers || {}, null, 2)} onChange={(e) => validateJson(e.currentTarget)} onBlur={(e) => { try { patch({ headers: jsonObject(e.target.value) }); setError(''); } catch { setError('Headers JSON 不合法，尚未应用'); } }} /></label>
            <label className="block space-y-1 text-sm"><span>{tUi("完整请求参数（支持嵌套 JSON）")}</span><textarea className={`${input} font-mono text-xs`} rows={5} value={bodyJson ?? JSON.stringify(protocol.body, null, 2)} onChange={(e) => { setBodyJson(e.target.value); validateJson(e.currentTarget); }} onBlur={(e) => { try { patch({ body: jsonObject(e.target.value) }); setBodyJson(null); setError(''); } catch { setError('请求参数 JSON 不合法'); } }} /></label>
            {protocol.poll?.method === 'POST' && <label className="block space-y-1 text-sm"><span>{tUi("查询请求体（任务 ID 使用 \"$taskId\"）")}</span><textarea key={JSON.stringify(protocol.poll.body)} className={input} rows={2} defaultValue={JSON.stringify(protocol.poll.body || { id: '$taskId' })} onChange={(e) => validateJson(e.currentTarget)} onBlur={(e) => { try { poll({ body: jsonObject(e.target.value) }); setError(''); } catch { setError('查询请求体 JSON 不合法，尚未应用'); } }} /></label>}
        </div></details>
    </div>;
}
