import type { QuizDto } from '../../../shared/messages';
import type { AnswerProps } from './Answer';
import type { PlayerProps } from './Player';

export type SessionPhase = 'LOBBY' | 'QUESTION' | 'REVEAL' | 'ENDED';

export interface SessionState {
  id: string;
  pin: string;
  quiz: QuizDto;
  phase: SessionPhase;
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  questionEndsAt: number | null;
  players: Record<string, PlayerProps>;
  answers: AnswerProps[];
  createdAt: number;
  endedAt: number | null;
}

export function emptySessionState(
  id: string,
  pin: string,
  quiz: QuizDto,
  createdAt: number,
): SessionState {
  return {
    id,
    pin,
    quiz,
    phase: 'LOBBY',
    currentQuestionIndex: -1,
    questionStartedAt: null,
    questionEndsAt: null,
    players: {},
    answers: [],
    createdAt,
    endedAt: null,
  };
}
