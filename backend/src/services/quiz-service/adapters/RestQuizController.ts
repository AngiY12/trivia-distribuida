import { Router } from 'express';
import { asyncHandler } from '../../../shared/http';
import type { QuizCreateRequest } from '../../../shared/messages';
import type { QuizService } from '../application/QuizService';

export class RestQuizController {
  constructor(private readonly quizService: QuizService) {}

  router(): Router {
    const router = Router();

    router.post(
      '/',
      asyncHandler(async (req, res) => {
        const quiz = await this.quizService.create(req.body as QuizCreateRequest);
        res.status(201).json({ quiz });
      }),
    );

    router.get(
      '/',
      asyncHandler(async (_req, res) => {
        res.json({ quizzes: this.quizService.list() });
      }),
    );

    router.get(
      '/:id',
      asyncHandler(async (req, res) => {
        res.json({ quiz: this.quizService.get(req.params.id) });
      }),
    );

    return router;
  }
}
