import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Plus, Square, Text } from 'lucide-react';
import type { ChatPanelHostProps } from '../../app/ChatPanelHost';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { openChatPanel } from '../../utils/chatPanelOpenStore';
import { openCanvasFeatureSettings } from '../../components/canvasFeatures/canvasFeatureTools';
import { useLiveStreamMessage } from '../../utils/chatStreamingStore';
import { withCodexChatModels } from '../../utils/codexChat';
import { VoiceInputControl } from '../voiceInput/VoiceInputControl';
import { startVoiceRecording } from '../voiceInput/voiceInputRuntime';
import { useVoiceSession } from '../voiceInput/voiceInputStore';
import { closeDesktopPetChat, isDesktopPetUiTarget, useDesktopPetChat } from './desktopPetChatStore';
import { useDesktopPetSettings } from './desktopPetStore';
import { speakDesktopPet, stopDesktopPetSpeech } from './desktopPetSpeech';
import { announceDesktopPet } from './desktopPetNotifications';
import { petComposerTop } from './desktopPetRuntime';
import './desktopPet.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function compactPetReply(text: string): string {
    return text.replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1');
}

function petBubbleText(content: string, hasAgentRecord: boolean): string {
    const text = compactPetReply(content).trim();
    if (hasAgentRecord && text.length > 72) return '生图记录已写入 Agent 聊天。';
    return text;
}

/** 使用主聊天的会话与执行器，流式更新仅在这个小面板内订阅。 */
export function DesktopPetChat(props: ChatPanelHostProps) {
    useUiLanguage();
    const ui = useDesktopPetChat();
    const settings = useDesktopPetSettings();
    const [menu, setMenu] = useState(false);
    const [modelDropdown, setModelDropdown] = useState<ChatModelDropdownActive>(null);
    const dock = useRef<HTMLElement>(null);
    const [draft, setDraft] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const pending = useRef(false);
    const list = useRef<HTMLDivElement>(null);
    const followReply = useRef(true);
    useEffect(() => {
        if (!ui.open) return;
        const dismiss = (event: PointerEvent) => {
            if (isDesktopPetUiTarget(event.target) || dock.current?.contains(event.target as Node)) return;
            setMenu(false);
            closeDesktopPetChat();
        };
        document.addEventListener('pointerdown', dismiss, true);
        return () => document.removeEventListener('pointerdown', dismiss, true);
    }, [ui.open]);
    const input = useRef<HTMLTextAreaElement>(null);
    const live = useLiveStreamMessage(ui.open ? props.currentChatId : null);
    const previousSending = useRef<string[]>(props.sendingChatSessionIds ?? []);
    const sentFromPet = useRef(new Set<string>());
    const voiceId = `desktop-pet-chat:${props.currentChatId}`;
    const voice = useVoiceSession(voiceId);
    const session = props.chatSessions.find((item) => item.id === props.currentChatId);
    const messages = (session?.messages ?? []).slice(-30).map((message) => live?.message.id === message.id ? live.message : message);
    if (live && !messages.some((message) => message.id === live.message.id)) messages.push(live.message);

    useEffect(() => {
        const sending = props.sendingChatSessionIds ?? [];
        for (const id of previousSending.current) {
            if (sending.includes(id)) continue;
            const finished = props.chatSessions.find((item) => item.id === id);
            const last = finished?.messages.filter((message) => message.role === 'assistant').slice(-1)[0];
            const fromPet = sentFromPet.current.delete(id);
            if (!settings.enabled || !last) continue;
            const failed = last.content.startsWith('❌') || last.toolSteps?.some((step) => step.status === 'error');
            if (fromPet && settings.speakReplies && !failed) speakDesktopPet(last.content);
            if (settings.notifyAgent && settings.linkMode === 'all' && (finished?.mode === 'agent' || finished?.mode === 'local-skill')) {
                announceDesktopPet({ text: failed ? '助手执行遇到问题，打开对话查看详情。' : '助手本轮处理已结束，打开对话查看结果。', kind: failed ? 'error' : 'success', silent: fromPet && settings.speakReplies && !failed });
            }
        }
        previousSending.current = sending;
    }, [props.sendingChatSessionIds, props.chatSessions, settings]);

    useEffect(() => {
        pending.current = false;
        setSubmitting(false);
    }, [props.isChatSending, props.currentChatId]);

    useEffect(() => {
        if (!ui.open || !settings.enabled) return;
        setMenu(false);
        input.current?.focus();
    }, [ui.open]);
    useEffect(() => {
        if (ui.open && settings.enabled && ui.voice) startVoiceRecording(voiceId);
    }, [ui.open, ui.voice, settings.enabled, voiceId]);

    useEffect(() => { if (list.current && followReply.current) list.current.scrollTop = list.current.scrollHeight; }, [live, session?.messages, ui.open]);
    useEffect(() => { if (!ui.open || !settings.enabled) stopDesktopPetSpeech(); }, [ui.open, settings.enabled]);
    useEffect(() => { if (!settings.enabled) closeDesktopPetChat(); }, [settings.enabled]);
    useEffect(() => { if (!menu) setModelDropdown(null); }, [menu]);

    const chatModels = useMemo(() => {
        const configs = props.apiConfigs ?? [];
        const merged = withCodexChatModels(configs.filter((model) => !model.type || model.type === 'Chat'));
        if (props.chatModel && !merged.some((model) => model.id === props.chatModel)) {
            const current = configs.find((model) => model.id === props.chatModel);
            return [...merged, current ?? { id: props.chatModel, modelName: props.chatModel }];
        }
        return merged;
    }, [props.apiConfigs, props.chatModel]);

    if (!ui.open || !settings.enabled) return null;
    const busy = props.isChatSending || submitting;
    const send = () => {
        if (busy || pending.current || voice.status !== 'idle' || !draft.trim()) return;
        pending.current = true;
        followReply.current = true;
        setSubmitting(true);
        sentFromPet.current.add(props.currentChatId);
        const text = draft.trim();
        setDraft('');
        stopDesktopPetSpeech();
        props.onSendChatMessage(text, { desktopPet: true, filesOverride: [], quotedFromOverride: null });
    };
    const expand = () => { closeDesktopPetChat(); openChatPanel(); };
    const anchor = ui.anchor;
    const left = anchor ? Math.max(12, Math.min(window.innerWidth - 342, anchor.x + anchor.width / 2 - 165)) : undefined;
    const top = anchor ? petComposerTop(anchor.y, anchor.height, window.innerHeight) : undefined;
    const reply = messages.filter((message) => message.role === 'assistant').slice(-1)[0];
    return (
        <section ref={dock} className="desktop-pet-chat" data-theme={props.isDark ? 'dark' : 'light'} aria-label={tUi("麻衣桌宠聊天")}
            style={anchor ? { left, top, right: 'auto', bottom: 'auto' } : undefined}
            onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}
            onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape' && voice.status === 'idle') { if (menu) setMenu(false); else closeDesktopPetChat(); } }}>
            {(reply || busy) && <div ref={list} className="desktop-pet-chat__reply" role="log" aria-label={tUi("麻衣的回复")}
                onScroll={(event) => { const el = event.currentTarget; followReply.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12; }}
                style={anchor ? (anchor.y > 160
                    ? { position: 'fixed', left, top: 'auto', bottom: window.innerHeight - Math.min(anchor.y, top ?? anchor.y) + 10, maxHeight: Math.min(106, Math.min(anchor.y, top ?? anchor.y) - 24) }
                    : { top: 54, bottom: 'auto', maxHeight: Math.min(106, Math.max(64, window.innerHeight - (top ?? 0) - 78)) }) : undefined}>
                <p>{reply?.content ? petBubbleText(reply.content, Boolean(reply.files?.length || reply.toolSteps?.length || reply.agentPendingStep)) : tUi("正在思考…")}</p>
                {Boolean(reply?.files?.length || reply?.toolSteps?.length || reply?.agentPendingStep) && <button onClick={expand}>{tUi("打开 Agent 聊天")}</button>}
            </div>}
            {menu && <div className="desktop-pet-chat__menu" aria-label={tUi("桌宠功能菜单")} style={top != null && top < 310 ? { top: 50, bottom: 'auto', maxHeight: window.innerHeight - top - 66 } : undefined}>
                <div className="desktop-pet-chat__model" role="group" aria-label={tUi("桌宠聊天模型")}>
                    <ChatModelDropdown
                        scopeId="desktop-pet-chat"
                        dropdownType="desktop-pet-chat-model"
                        value={props.chatModel}
                        models={chatModels}
                        isDark={props.isDark}
                        activeDropdown={modelDropdown}
                        setActiveDropdown={setModelDropdown}
                        onSelect={props.onSetChatModel}
                        disabled={busy}
                        scrollToSelected={false}
                        menuPlacement="auto"
                        menuMaxHeight={260}
                        buttonVariant="bare"
                        menuClassName="sketch-chat-popover"
                        leadingIcon={<Text size={13} />}
                    />
                </div>
                <button disabled={busy} onClick={() => { setMenu(false); startVoiceRecording(voiceId); }}>{tUi("语音输入")}</button>
                <button disabled={busy} onClick={() => { props.onCreateNewChat(); setDraft(''); setMenu(false); }}>{tUi("开始新聊天")}</button>
                <button onClick={() => { setMenu(false); openCanvasFeatureSettings('pet'); }}>{tUi("性格与通知设置")}</button>
                <button onClick={closeDesktopPetChat}>{tUi("收起")}</button>
            </div>}
            <form onSubmit={(event) => { event.preventDefault(); send(); }}>
                <button type="button" className="desktop-pet-chat__plus" aria-label={tUi("桌宠功能")} aria-expanded={menu} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setMenu((open) => !open); }}><Plus size={17} /></button>
                <textarea ref={input} aria-label={tUi("和麻衣聊天")} placeholder={busy ? tUi("正在处理…") : tUi("开始新聊天")} rows={1} value={draft} onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }} />
                {busy ? <button type="button" className="desktop-pet-chat__send" aria-label={tUi("停止回复")} onClick={() => { stopDesktopPetSpeech(); props.onCancelChatSend?.(); }}><Square size={13} /></button>
                    : <button type="submit" className="desktop-pet-chat__send" aria-label={tUi("发送给麻衣")} disabled={!draft.trim() || voice.status !== 'idle'}><ArrowUp size={15} /></button>}
            </form>
            <div className={`desktop-pet-chat__voice${voice.status === 'idle' ? ' desktop-pet-chat__voice--idle' : ''}`}>
                <VoiceInputControl key={voiceId} nodeId={voiceId} value={draft} onChange={setDraft} isDark={props.isDark} disabled={busy} />
            </div>
        </section>
    );
}
