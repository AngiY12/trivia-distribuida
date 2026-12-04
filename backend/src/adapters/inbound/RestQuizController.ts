import { Router } from 'express';
import type { ManageQuizUseCase } from '../../application/usecases/ManageQuizUseCase';

export class RestQuizController {
  constructor(private readonly manageQuiz: ManageQuizUseCase) {}

  router(): Router {
    const router = Router();

    router.post('/', (req, res) => {
      const quiz = this.manageQuiz.create(req.body);
      res.status(201).json({ quiz });
    });

    router.get('/', (_req, res) => {
      res.json({ quizzes: this.manageQuiz.list() });
    });

    router.get('/:id', (req, res) => {
      res.json({ quiz: this.manageQuiz.get(req.params.id) });
    });

    return router;
  }
}
