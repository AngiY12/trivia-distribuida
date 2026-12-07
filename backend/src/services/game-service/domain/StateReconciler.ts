import type {
  AnswerSubmittedPayload,
  DomainEventDto,
  PlayerJoinedPayload,
  QuestionRevealedPayload,
  QuestionStartedPayload,
  SessionCreatedPayload,
  SessionEndedPayload,
} from '../../../shared/messages';
import type { SessionState } from './SessionState';

/**
 * Reconciliador determinista de game-service.
 *
 * Solo conoce su propio estado de sesión y los DTOs del contrato de eventos.
 * No importa dominio, repositorios ni casos de uso de quiz-service o sync-service.
 */
export class StateReconciler {
  static apply(state: SessionState | null, event: DomainEventDto): SessionState | null {
    switch (event.type) {
      case 'SESSION_CREATED': {
        const payload = event.payload as unknown as SessionCreatedPayload;
        return {
          id: payload.sessionId,
          pin: payload.pin,
          quiz: payload.quiz,
          phase: 'LOBBY',
          currentQuestionIndex: -1,
          questionStartedAt: null,
          questionEndsAt: null,
          players: {},
          answers: [],
          createdAt: payload.createdAt,
          endedAt: null,
        };
      }
      case 'PLAYER_JOINED': {
        if (!state) return null;
        const payload = event.payload as unknown as PlayerJoinedPayload;
        if (state.players[payload.playerId]) return state;
        return {
          ...state,
          players: {
            ...state.players,
            [payload.playerId]: {
              id: payload.playerId,
              name: payload.name,
              score: 0,
              joinedAt: payload.joinedAt,
              connected: true,
            },
          },
        };
      }
      case 'QUESTION_STARTED': {
        if (!state) return null;
        const payload = event.payload as unknown as QuestionStartedPayload;
        return {
          ...state,
          phase: 'QUESTION',
          currentQuestionIndex: payload.questionIndex,
          questionStartedAt: payload.startedAt,
          questionEndsAt: payload.endsAt,
        };
      }
      case 'ANSWER_SUBMITTED': {
        if (!state) return null;
        const payload = event.payload as unknown as AnswerSubmittedPayload;
        const answer = payload.answer;
        if (state.answers.some((item) => item.eventId === answer.eventId)) return state;
        const player = state.players[answer.playerId];
        if (!player) return state;
        return {
          ...state,
          answers: [...state.answers, answer],
          players: {
            ...state.players,
            [answer.playerId]: {
              ...player,
              score: player.score + answer.points,
            },
          },
        };
      }
      case 'QUESTION_REVEALED': {
        if (!state) return null;
        const payload = event.payload as unknown as QuestionRevealedPayload;
        return {
          ...state,
          phase: 'REVEAL',
          currentQuestionIndex: payload.questionIndex,
        };
      }
      case 'SESSION_ENDED': {
        if (!state) return null;
        const payload = event.payload as unknown as SessionEndedPayload;
        return {
          ...state,
          phase: 'ENDED',
          endedAt: payload.endedAt,
        };
      }
      default:
        return state;
    }
  }

  static replay(events: DomainEventDto[], sessionId?: string): SessionState | null {
    let state: SessionState | null = null;
    for (const event of events) {
      if (sessionId && event.sessionId !== sessionId) continue;
      state = StateReconciler.apply(state, event);
    }
    return state;
  }

  static needsResync(clientSeq: number, serverSeq: number): boolean {
    return clientSeq < serverSeq;
  }
}
