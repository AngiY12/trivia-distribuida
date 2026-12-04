export interface ScoreInput {
  isCorrect: boolean;
  questionStartedAt: number;
  questionEndsAt: number;
  receivedAt: number;
}

export interface ScoreResult {
  points: number;
  remainingMs: number;
  remainingFraction: number;
}

/**
 * Cálculo justo por tiempo:
 *  - Respuesta incorrecta = 0 puntos.
 *  - Respuesta correcta = BASE + BONUS * fracción de tiempo restante.
 * Se usa el instante de recepción del servidor (no el timestamp del cliente)
 * para evitar manipulación de reloj y premiar la rapidez real.
 */
export class ScoreCalculator {
  static readonly BASE_POINTS = 500;
  static readonly TIME_BONUS_POINTS = 500;

  static calculate(input: ScoreInput): ScoreResult {
    if (!input.isCorrect) {
      return { points: 0, remainingMs: 0, remainingFraction: 0 };
    }
    const duration = Math.max(1, input.questionEndsAt - input.questionStartedAt);
    const remainingMs = Math.max(0, Math.min(duration, input.questionEndsAt - input.receivedAt));
    const remainingFraction = remainingMs / duration;
    const points = Math.round(
      ScoreCalculator.BASE_POINTS + ScoreCalculator.TIME_BONUS_POINTS * remainingFraction,
    );
    return { points, remainingMs, remainingFraction };
  }
}
