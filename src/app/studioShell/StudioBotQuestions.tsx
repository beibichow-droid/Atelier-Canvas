import { StudioHarnessQuestions } from './StudioHarnessTasks';
import { BotAvatar } from './StudioBotAvatar';
import { answerBotQuestions, stopBotTask } from './studioBotRuntime';
import { toastError } from '../../utils/toastStore';
import type { BotProfile, BotTask } from './studioBots';

export function StudioBotQuestions({ tasks, profiles }: { tasks: BotTask[]; profiles: BotProfile[] }) {
    const pending = tasks.flatMap(task => task.runs.filter(run => run.status === 'needs_input' && run.questions).map(run => ({ task, run })));
    if (!pending.length) return null;
    return <section className="studio-bot-question-dock" aria-label="Bot 等待你的选择" aria-live="polite">
        {pending.map(({ task, run }) => {
            const bot = profiles.find(bot => bot.id === run.botId), request = run.questions!;
            return <div key={`${run.id}:${request.id}`}><header><BotAvatar look={bot?.avatar} size={22} /><strong>{bot?.name || run.formerBot?.name || 'Bot'} · 需要你选择</strong></header>
                <StudioHarnessQuestions request={request} onAnswer={answers => {
                    try { answerBotQuestions(run.id, answers, request.id); }
                    catch (error) { toastError(error instanceof Error ? error.message : String(error)); }
                }} onCancel={() => stopBotTask(task.id)} />
            </div>;
        })}
    </section>;
}
