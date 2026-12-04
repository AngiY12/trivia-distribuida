import type { SessionState } from './SessionState';

export interface ScoreboardEntry {
  playerId: string;
  name: string;
  score: number;
  rank: number;
  correctAnswers: number;
}

/**
 * Proyección de solo lectura para el marcador. Ordena por puntaje y,
 * en empate, por orden de ingreso (determinista y anti-aleatorio).
 */
export class Scoreboard {
  static build(state: SessionState): ScoreboardEntry[] {
    const correctByPlayer = new Map<string, number>();
    for (const answer of state.answers) {
      if (answer.isCorrect) {
        correctByPlayer.set(answer.playerId, (correctByPlayer.get(answer.playerId) ?? 0) + 1);
      }
    }
    return Object.values(state.players)
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        score: player.score,
        rank: 0,
        correctAnswers: correctByPlayer.get(player.id) ?? 0,
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const pa = state.players[a.playerId];
        const pb = state.players[b.playerId];
        return pa.joinedAt - pb.joinedAt;
      })
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
  }
}
