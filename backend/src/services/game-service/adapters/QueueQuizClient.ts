import type {
  QuizFetchRequest,
  QuizFetchResponse,
  QuizDto,
} from '../../../shared/messages';
import { QUEUE_TOPICS } from '../../../shared/messages';
import type { MessageQueue } from '../../../shared/message-queue/VirtualMessageQueue';
import type { QuizClient } from '../application/QuizClient';

export class QueueQuizClient implements QuizClient {
  constructor(private readonly queue: MessageQueue) {}

  async fetch(quizId: string): Promise<QuizDto | null> {
    const response = await this.queue.request<QuizFetchRequest, QuizFetchResponse>(
      QUEUE_TOPICS.quizFetch,
      { quizId },
    );
    return response.quiz;
  }
}
