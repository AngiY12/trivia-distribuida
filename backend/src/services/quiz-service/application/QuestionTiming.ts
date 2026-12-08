export const DEFAULT_QUESTION_TIME_MS = 20000;

export interface QuestionTimeLimitLike {
  timeLimitMs?: number;
  timeLimitSeconds?: number;
}

export function resolveQuestionTimeLimitMs(question: QuestionTimeLimitLike): number {
  const candidate =
    question.timeLimitMs !== undefined
      ? question.timeLimitMs
      : question.timeLimitSeconds !== undefined
        ? question.timeLimitSeconds * 1000
        : undefined;
  const ms = Number(candidate);
  if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
  return DEFAULT_QUESTION_TIME_MS;
}
