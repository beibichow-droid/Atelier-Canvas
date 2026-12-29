import { Plus, Trash2 } from 'lucide-react';
import { MAX_PROVIDER_HEADERS, validateProviderHeaders, type ProviderHeader } from '../../config/providerHeaders';
import { tUi } from '../../i18n/uiLanguage';

export function ProviderHeadersFields({ headers, onChange }: { headers: ProviderHeader[]; onChange: (headers: ProviderHeader[]) => void }) {
    const problem = validateProviderHeaders(headers);
    const hasUserAgent = headers.some((header) => header.name.trim().toLowerCase() === 'user-agent');
    const update = (index: number, patch: Partial<ProviderHeader>) => onChange(headers.map((header, item) => item === index ? { ...header, ...patch } : header));
    return <div className="api-access-headers">
        <div className="api-access-header-actions">
            <span>{tUi("自定义请求头")}<small>{tUi("跟随该服务商的模型都会带上。密钥和 Content-Type 仍由协议设置，这里不能覆盖。")}</small></span>
            {!hasUserAgent && <button type="button" disabled={headers.length >= MAX_PROVIDER_HEADERS} onClick={() => onChange([...headers, { name: 'User-Agent', value: '' }])}>{tUi("添加 User-Agent")}</button>}
        </div>
        {headers.map((header, index) => <div className="api-access-headers-row" key={index}>
            <input aria-label={tUi("请求头 {0} 名称", index + 1)} value={header.name} placeholder="Header" onChange={(event) => update(index, { name: event.target.value })} />
            <input aria-label={tUi("请求头 {0} 值", index + 1)} type={/token|key|secret/i.test(header.name) ? 'password' : 'text'} autoComplete="off" value={header.value} placeholder={tUi("值")} onChange={(event) => update(index, { value: event.target.value })} />
            <button type="button" aria-label={tUi("删除请求头 {0}", index + 1)} onClick={() => onChange(headers.filter((_, item) => item !== index))}><Trash2 size={14} /></button>
        </div>)}
        <div className="api-access-header-actions">
            <button type="button" disabled={headers.length >= MAX_PROVIDER_HEADERS} onClick={() => onChange([...headers, { name: '', value: '' }])}><Plus size={14} />{tUi("添加请求头")}</button>
            <small>{problem || `${headers.length}/${MAX_PROVIDER_HEADERS}`}</small>
        </div>
        {problem && <p className="api-access-error" role="alert">{problem}</p>}
    </div>;
}
