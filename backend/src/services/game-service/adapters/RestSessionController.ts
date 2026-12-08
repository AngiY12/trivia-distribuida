import { Router } from 'express';
import { asyncHandler } from '../../../shared/http';
import type { SessionState } from '../domain/SessionState';
import type { GameService } from '../application/GameService';

function sessionView(state: SessionState): SessionState & { serverTime: number } {
  return { ...state, serverTime: Date.now() };
}

/**
 * Adaptador HTTP exclusivo de game-service.
 * Las respuestas mantienen el contrato existente del Smart Client.
 */
export class RestSessionController {
  constructor(private readonly game: GameService) {}

  router(): Router {
    const router = Router();

    router.post(
      '/',
      asyncHandler(async (req, res) => {
        const { quizId } = req.body as { quizId: string };
        res.status(201).json(await this.game.createSession(quizId));
      }),
    );

    router.post(
      '/join',
      asyncHandler(async (req, res) => {
        const { pin, name } = req.body as { pin: string; name: string };
        res.status(201).json(await this.game.joinSession(pin, name));
      }),
    );

    router.get('/by-pin/:pin', (req, res) => {
      res.json({ state: sessionView(this.game.findByPin(req.params.pin)) });
    });

    router.get('/', (_req, res) => {
      res.json({ sessions: this.game.listSessions() });
    });

    router.get('/:id', (req, res) => {
      res.json({ state: sessionView(this.game.getState(req.params.id)) });
    });

    router.get('/:id/scoreboard', (req, res) => {
      res.json({ scoreboard: this.game.scoreboard(req.params.id) });
    });

    router.get(
      '/:id/resume',
      asyncHandler(async (req, res) => {
        const since = Number(req.query.since ?? 0);
        const result = await this.game.resume(
          req.params.id,
          Number.isFinite(since) ? since : 0,
        );
        res.json({ ...result, state: sessionView(result.state) });
      }),
    );

    router.post(
      '/:id/start',
      asyncHandler(async (req, res) => {
        const index = req.body?.index;
        const state = await this.game.startQuestion(
          req.params.id,
          typeof index === 'number' ? index : undefined,
        );
        res.json({ state: sessionView(state) });
      }),
    );

    router.post(
      '/:id/reveal',
      asyncHandler(async (req, res) => {
        res.json({ state: sessionView(await this.game.revealQuestion(req.params.id)) });
      }),
    );

    router.post(
      '/:id/end',
      asyncHandler(async (req, res) => {
        res.json({ state: sessionView(await this.game.endSession(req.params.id)) });
      }),
    );

    router.post(
      '/:id/answers',
      asyncHandler(async (req, res) => {
        const { playerId, questionIndex, optionIndex, eventId, submittedAt } = req.body as {
          playerId: string;
          questionIndex: number;
          optionIndex: number;
          eventId: string;
          submittedAt?: number;
        };
        const result = await this.game.submitAnswer({
          sessionId: req.params.id,
          playerId,
          questionIndex,
          optionIndex,
          eventId,
          submittedAt,
        });
        res.status(201).json(result);
      }),
    );

    router.get('/:id/state-projection', (req, res) => {
      const state = this.game.stateProjection(req.params.id);
      res.json({ state: state ? sessionView(state) : null });
    });

    return router;
  }
}
