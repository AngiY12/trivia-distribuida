import type { SessionModel, ScoreboardEntryModel } from './models';

export function buildScoreboard(session: SessionModel): ScoreboardEntryModel[] {
  const correctByPlayer = new Map<string, number>();
  for (const answer of session.answers) {
    if (answer.isCorrect) {
      correctByPlayer.set(answer.playerId, (correctByPlayer.get(answer.playerId) ?? 0) + 1);
    }
  }
  return Object.values(session.players)
    .map((player) => ({
      playerId: player.id,
      name: player.name,
      score: player.score,
      rank: 0,
      correctAnswers: correctByPlayer.get(player.id) ?? 0,
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return session.players[a.playerId].joinedAt - session.players[b.playerId].joinedAt;
    })
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export function currentQuestion(session: SessionModel | null) {
  if (!session) return null;
  const index = session.currentQuestionIndex;
  if (index < 0 || index >= session.quiz.questions.length) return null;
  return session.quiz.questions[index];
}
