export const DEFAULT_QUESTION_TIME_MS = 20000;

/** Margen para aceptar respuestas en vuelo después del cierre visible. */
export const ANSWER_GRACE_MS = 1500;

export interface QuestionTimeLimitLike {
  timeLimitMs?: number;
  timeLimitSeconds?: number;
}

/**
 * Normaliza el tiempo límite de una pregunta a milisegundos.
 * Acepta `timeLimitMs` (preferido) o `timeLimitSeconds` por compatibilidad.
 */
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
