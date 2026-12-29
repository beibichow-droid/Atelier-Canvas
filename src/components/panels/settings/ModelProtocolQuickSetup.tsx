import { useState } from 'react';
import type { ApiConfig } from '../../../config/api.types';
import { applyModelProtocolMatch, matchModelProtocol, type ModelProtocolMatch } from '../../../features/apiAccess/modelProtocolMatch';
import { tUi } from '../../../i18n/uiLanguage';

export function ModelProtocolQuickSetup({ config, providerUrl, inputClass, onApply }: {
    config: ApiConfig; providerUrl?: string; inputClass: string; onApply: (config: ApiConfig) => void;
}) {
    const [example, setExample] = useState('');
    const [imported, setImported] = useState<{ signature: string; match: ModelProtocolMatch } | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const signature = JSON.stringify([config.type, config.url, config.modelName, config.key, config.customProtocol, config.chatProtocol, config.nativeChat, providerUrl]);
    let suggested: ModelProtocolMatch | null = null;
    try { suggested = matchModelProtocol(config); } catch { /* 地址输入未完成时不打断填写。 */ }
    const match = imported?.signature === signature ? imported.match : suggested;
    return <div className="rounded-xl border border-zinc-500/30 p-3 space-y-2 text-sm" aria-label={tUi('按当前输入匹配接口')}>
        <strong>{tUi('按当前输入匹配接口')}</strong>
        <p className="text-xs opacity-65">{tUi('根据当前地址识别兼容格式；粘贴示例可进一步匹配实际字段。应用后仍可编辑。')}</p>
        {config.type === 'Chat' && <>
            <textarea aria-label={tUi('对话接口示例')} className={inputClass} rows={2} value={example} placeholder={tUi('粘贴对话 cURL 或请求体 JSON…')}
                onChange={event => { setExample(event.target.value); setImported(null); setError(''); setNotice(''); }} />
            <button type="button" className="text-xs underline" onClick={() => {
                try { if (!example.trim()) throw new Error('请先粘贴对话接口示例'); const match = matchModelProtocol(config, example); if (!match) throw new Error('未识别到接口格式，请补充完整示例'); setImported({ signature, match }); setError(''); }
                catch (cause) { setError((cause as Error).message); }
            }}>{tUi('识别对话示例')}</button>
        </>}
        {match ? <div className="space-y-1" aria-label={tUi('接口匹配预览')}>
            <p><strong>{match.title}</strong> · {tUi(match.reason)}</p>
            <p className="break-all text-xs opacity-75">POST {match.endpoint}</p>
            <p className="break-words text-xs opacity-75">{tUi('请求字段：')}{match.fields.join('、')}</p>
            {match.patch.customProtocol?.poll && <div className="space-y-1 break-all text-xs opacity-75">
                <p>{tUi('状态查询：')}{match.patch.customProtocol.poll.method} {match.patch.url}{match.patch.customProtocol.poll.path}</p>
                <p>{tUi('任务 ID 字段：')}{match.patch.customProtocol.poll.taskIdPath} · {tUi('状态字段：')}{match.patch.customProtocol.poll.statusPath || tUi('按视频地址判断')}</p>
                {match.patch.customProtocol.poll.result && <p>{tUi('结果查询：')}{match.patch.customProtocol.poll.result.method} {match.patch.url}{match.patch.customProtocol.poll.result.path}</p>}
                <p>{tUi(config.type === 'Image' ? '图片结果字段：' : '视频结果字段：')}{[...match.patch.customProtocol.resultPaths, ...(match.patch.customProtocol.base64Paths || [])].join('、')}</p>
            </div>}
            <button type="button" className="rounded-lg border border-zinc-500 px-3 py-1.5 text-xs" onClick={() => {
                onApply(applyModelProtocolMatch(config, match, providerUrl)); setImported(null); setExample(''); setNotice('已填入匹配配置，请核对后保存模型。'); setError('');
            }}>{tUi('应用匹配配置')}</button>
        </div> : <p className="text-xs opacity-65">{tUi('此地址尚不能确定请求字段，请在下方粘贴接口示例，或在添加服务商时选择「让 Agent 帮我接入」。')}</p>}
        {error && <p role="alert" className="text-xs text-red-400">{tUi(error)}</p>}
        {notice && <p role="status" className="text-xs opacity-75">{tUi(notice)}</p>}
    </div>;
}
