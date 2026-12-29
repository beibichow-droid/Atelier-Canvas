import { Check, ChevronDown, Pause, Play, Target } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { HarnessPlanStep, HarnessQuestionRequest, HarnessAnswer } from '../../utils/studioHarnessInteraction';
import type { HarnessGoal } from '../../utils/studioHarnessGoal';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHarnessTasks({ steps, stopped = false }: { steps: readonly HarnessPlanStep[]; stopped?: boolean }) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!open) return;
        const dismiss = (event: MouseEvent) => {
            if (!root.current?.contains(event.target as Node)) setOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', dismiss);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('mousedown', dismiss);
            document.removeEventListener('keydown', escape);
        };
    }, [open]);
    if (!steps.length) return null;
    const total = steps.length;
    const done = steps.filter(step => step.status === 'done').length;
    const runningStep = steps.find(step => step.status === 'running');
    const active = steps.filter(step => step.status === 'running').length;
    const pending = total - done - active;
    const allDone = done === total;
    const ratio = total > 0 ? done / total : 0;
    const r = 6;
    const c = 2 * Math.PI * r;
    const statusLabel = active && !stopped && runningStep
        ? runningStep.text
        : allDone
            ? tUi('全部完成')
            : tUi('任务进度');
    return <section ref={root} className={`studio-harness-tasks${open ? ' is-open' : ''}${allDone ? ' is-done' : ''}${active && !stopped ? ' is-running' : ''}`} aria-label={tUi("任务步骤")}>
        <button type="button" className="studio-harness-tasks__pill" aria-expanded={open} onClick={() => setOpen(value => !value)}>
            <svg className="studio-harness-tasks__ring" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.75" />
                <circle cx="8" cy="8" r={r} fill="none" stroke={allDone ? '#34c77b' : active && !stopped ? '#60a5fa' : '#34c77b'} strokeWidth="1.75" strokeLinecap="round" strokeDasharray={`${c * ratio} ${c}`} transform="rotate(-90 8 8)" />
            </svg>
            <span className="studio-harness-tasks__label">{statusLabel}</span>
            <span className="studio-harness-tasks__count">{done}/{total}</span>
            <ChevronDown size={13} className={open ? 'is-expanded' : ''} />
        </button>
        {open && <div className="studio-harness-tasks__pop" role="dialog" aria-label={tUi("任务列表")}>
            <header>
                <strong>{tUi('任务进度')}</strong>
                <span>{[done ? `${done} 已完成` : '', active ? `${active} ${stopped ? '已暂停' : '进行中'}` : '', pending ? `${pending} 待处理` : ''].filter(Boolean).join(' · ')}</span>
            </header>
            <div className="studio-harness-tasks__progress" aria-hidden="true">
                <i style={{ width: `${Math.round(ratio * 100)}%` }} />
            </div>
            <ul>
                {steps.map(step => {
                    const isPaused = stopped && step.status === 'running';
                    return <li key={step.text} data-status={step.status} title={step.text} className={isPaused ? 'is-paused' : undefined}>
                        <span className="studio-harness-tasks__mark" aria-label={step.status === 'done' ? tUi("已完成") : step.status === 'running' ? (stopped ? tUi("已暂停") : tUi("进行中")) : tUi("待处理")}>
                            {step.status === 'done' ? <Check size={9} strokeWidth={3} /> : null}
                        </span>
                        <span className="studio-harness-tasks__text">{step.text}</span>
                    </li>;
                })}
            </ul>
        </div>}
    </section>;
}

export function StudioHarnessGoal({ goal, sending, onPause, onResume }: { goal?: HarnessGoal; sending: boolean; onPause: () => void; onResume: () => void }) {
    useUiLanguage();
    if (!goal) return null;
    return <section className="studio-harness-goal" aria-label={tUi("持续目标")}><Target size={15} /><div><strong>{goal.objective}</strong><span>{tUi(({ active: '进行中', paused: '已暂停', blocked: '受阻', complete: '已完成' })[goal.phase])} · {goal.roundsStarted}/{goal.maxGoalRounds}{tUi(" 轮")}{goal.blockedReason ? ` · ${goal.blockedReason}` : ''}</span></div>
        {goal.phase === 'active' ? <button type="button" onClick={onPause} aria-label={tUi("暂停目标")}><Pause size={14} />{tUi("暂停")}</button> : goal.phase !== 'complete' ? <button type="button" disabled={sending} onClick={onResume} aria-label={tUi("继续目标")}><Play size={14} />{tUi("继续")}</button> : <Check size={15} />}
    </section>;
}

export function StudioHarnessQuestions({ request, onAnswer, onCancel }: { request: HarnessQuestionRequest; onAnswer: (answers: HarnessAnswer[]) => void; onCancel: () => void }) {
    useUiLanguage();
    const [answers, setAnswers] = useState<HarnessAnswer[]>(() => request.questions.map(question => ({ id: question.id, selected: [] })));
    const [step, setStep] = useState(0);
    const [reached, setReached] = useState(0);
    const update = (id: string, patch: Partial<HarnessAnswer>) => setAnswers(current => current.map(answer => answer.id === id ? { ...answer, ...patch } : answer));
    const isAnswered = (answer: HarnessAnswer) => !!(answer.selected.length || answer.custom?.trim());
    const ready = answers.every(isAnswered);
    const total = request.questions.length;
    const question = request.questions[step];
    const answer = answers.find(item => item.id === question.id)!;
    const last = step === total - 1;
    const go = (index: number) => { const next = Math.max(0, Math.min(total - 1, index)); setStep(next); setReached(value => Math.max(value, next)); };
    const pick = (label: string) => update(question.id, { custom: '', selected: question.multiSelect ? (answer.selected.includes(label) ? answer.selected.filter(item => item !== label) : [...answer.selected, label]) : [label] });
    return <form className='studio-harness-questions qcard' aria-label={tUi('等待回答')} onSubmit={event => { event.preventDefault(); if (last && ready) onAnswer(answers); }}>
        <fieldset className='qcard__body'>
            <legend>{question.header ? <em>{question.header}</em> : null}{question.question}</legend>
            <div className='qcard__options' role={question.multiSelect ? 'group' : 'radiogroup'}>
                {question.options.map(option => <label key={option.label} className={answer.selected.includes(option.label) ? 'is-selected' : ''}>
                    <input type={question.multiSelect ? 'checkbox' : 'radio'} name={question.id} checked={answer.selected.includes(option.label)} onChange={() => pick(option.label)} />
                    <span>{tUi(option.label)}{option.description && <small>{option.description}</small>}</span>
                </label>)}
            </div>
            <input type='text' className='qcard__text' aria-label={tUi('{0} 补充回答', question.header || question.id)} placeholder={question.options.length ? tUi('或填写自己的答案') : tUi('填写回答')} value={answer.custom || ''} onChange={event => update(question.id, { custom: event.target.value, ...(question.multiSelect ? {} : { selected: [] }) })} />
        </fieldset>
        <footer className='qcard__foot'>
            <div className='qcard__steps' role='group' aria-label={tUi('问题进度')}>
                {request.questions.map((item, index) => {
                    const done = isAnswered(answers[index]);
                    const state = index === step ? 'current' : done ? 'done' : index < reached ? 'skipped' : 'idle';
                    return <button key={item.id} type='button' className={`qcard__bar is-${state}`} title={item.question} aria-current={index === step} aria-label={`Question ${index + 1} of ${total}: ${item.question}${done ? ' (answered)' : ''}`} onClick={() => go(index)} />;
                })}
            </div>
            <div className='qcard__actions'>
                <button type='button' className='is-ghost' onClick={onCancel}>{tUi('停止任务')}</button>
                {!last && <button type='button' onClick={() => go(step + 1)}>{isAnswered(answer) ? tUi('继续') : tUi('跳过')}</button>}
                {last && <button type='submit' className='is-primary' disabled={!ready}>{tUi('提交答案并继续')}</button>}
            </div>
        </footer>
    </form>;
}
