import type { OpenRouterReplyInfo } from '../../utils/openRouterResponse';

export function OpenRouterReplyDetails({ info }: { info?: OpenRouterReplyInfo }) {
    if (!info) return null;
    const usage = info.usage;
    return <div data-openrouter-reply className="px-1 text-[10px] leading-relaxed text-zinc-500" title="OpenRouter 返回的本次请求用量；缓存由平台自动处理，未返回的字段不估算。">
        {usage && <div>
            输入 {usage.inputTokens.toLocaleString()} · 输出 {usage.outputTokens.toLocaleString()}
            {' · 缓存命中 '}{usage.cacheReported ? `${usage.cachedInputTokens.toLocaleString()}${usage.inputTokens > 0 ? ` (${Math.round(usage.cachedInputTokens / usage.inputTokens * 100)}%)` : ''}` : '未返回'}
            {usage.cacheWriteTokens !== undefined && <> · 写入 {usage.cacheWriteTokens.toLocaleString()}</>}
            {usage.reasoningOutputTokens !== undefined && <> · 思考 {usage.reasoningOutputTokens.toLocaleString()}</>}
            {usage.cost !== undefined && <> · ${usage.cost.toFixed(6)}</>}
            {usage.webSearchRequests !== undefined && <> · 搜索 {usage.webSearchRequests}</>}
        </div>}
        {!!info.sources?.length && <div className="flex flex-wrap gap-x-2">{info.sources.map((source, index) =>
            <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" title={source.url}>{index + 1}. {source.title}</a>)}</div>}
    </div>;
}
