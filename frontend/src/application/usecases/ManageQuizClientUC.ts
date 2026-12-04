import type { QuizModel } from '../../domain/models';
import type { CreateQuizInput, QuizGateway } from '../ports';

export class ManageQuizClientUC {
  constructor(private readonly gateway: QuizGateway) {}

  list(): Promise<QuizModel[]> {
    return this.gateway.listQuizzes();
  }

  create(input: CreateQuizInput): Promise<QuizModel> {
    return this.gateway.createQuiz(input);
  }
}
