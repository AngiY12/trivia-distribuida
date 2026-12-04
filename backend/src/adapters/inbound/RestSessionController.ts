import { Router } from 'express';
import { Scoreboard } from '../../domain/session/Scoreboard';
import type { SessionState } from '../../domain/session/SessionState';
import type { LiveSessionUseCase } from '../../application/usecases/LiveSessionUseCase';
import type { SubmitAnswerUseCase } from '../../application/usecases/SubmitAnswerUseCase';
import type { ResumeSessionUseCase } from '../../application/usecases/ResumeSessionUseCase';
import type { SessionProjectionService } from '../../application/services/SessionProjectionService';

/**
 * Adjunta el reloj del servidor a la vista de la sesión. El Smart Client
 * calcula el tiempo restante como `questionEndsAt - serverTime`, sin depender
 * del reloj local del dispositivo.
 */
function sessionView(state: SessionState): SessionState & { serverTime: number } {
  return { ...state, serverTime: Date.now() };
}

export class RestSessionController {
  constructor(
    private readonly liveSession: LiveSessionUseCase,
    private readonly submitAnswer: SubmitAnswerUseCase,
    private readonly resumeSession: ResumeSessionUseCase,
    private readonly projection: SessionProjectionService,
  ) {}

  router(): Router {
    const router = Router();

    router.post('/', (req, res) => {
      const { quizId } = req.body as { quizId: string };
      res.status(201).json(this.liveSession.createSession(quizId));
    });

    router.post('/join', (req, res) => {
      const { pin, name } = req.body as { pin: string; name: string };
      res.status(201).json(this.liveSession.joinSession(pin, name));
    });

    // Debe declararse antes de /:id para no colisionar con el param.
    router.get('/by-pin/:pin', (req, res) => {
      res.json({ state: sessionView(this.liveSession.findByPin(req.params.pin)) });
    });

    router.get('/', (_req, res) => {
      res.json({ sessions: this.liveSession.listSessions() });
    });

    router.get('/:id', (req, res) => {
      res.json({ state: sessionView(this.liveSession.getState(req.params.id)) });
    });

    router.get('/:id/scoreboard', (req, res) => {
      const state = this.liveSession.getState(req.params.id);
      res.json({ scoreboard: Scoreboard.build(state) });
    });

    router.get('/:id/resume', (req, res) => {
      const since = Number(req.query.since ?? 0);
      const result = this.resumeSession.execute(
        req.params.id,
        Number.isFinite(since) ? since : 0,
      );
      res.json({ ...result, state: sessionView(result.state) });
    });

    router.post('/:id/start', (req, res) => {
      const index = req.body?.index;
      const state = this.liveSession.startQuestion(
        req.params.id,
        typeof index === 'number' ? index : undefined,
      );
      res.json({ state: sessionView(state) });
    });

    router.post('/:id/reveal', (req, res) => {
      res.json({ state: sessionView(this.liveSession.revealQuestion(req.params.id)) });
    });

    router.post('/:id/end', (req, res) => {
      res.json({ state: sessionView(this.liveSession.endSession(req.params.id)) });
    });

    router.post('/:id/answers', (req, res) => {
      const { playerId, questionIndex, optionIndex, eventId, submittedAt } = req.body as {
        playerId: string;
        questionIndex: number;
        optionIndex: number;
        eventId: string;
        submittedAt?: number;
      };
      const result = this.submitAnswer.execute({
        sessionId: req.params.id,
        playerId,
        questionIndex,
        optionIndex,
        eventId,
        submittedAt,
      });
      res.status(201).json(result);
    });

    router.get('/:id/state-projection', (req, res) => {
      const state = this.projection.get(req.params.id);
      res.json({ state: state ? sessionView(state) : null });
    });

    return router;
  }
}
