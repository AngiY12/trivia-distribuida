import { Question, type QuestionProps } from './Question';

export interface QuizProps {
  id: string;
  title: string;
  questions: QuestionProps[];
  createdAt: number;
}

/**
 * Agregado Quiz. Raíz de consistencia para el banco de preguntas.
 */
export class Quiz {
  readonly id: string;
  readonly title: string;
  private readonly _questions: Question[];
  readonly createdAt: number;

  private constructor(id: string, title: string, questions: Question[], createdAt: number) {
    this.id = id;
    this.title = title;
    this._questions = questions;
    this.createdAt = createdAt;
  }

  static create(props: QuizProps): Quiz {
    if (!props.id || props.id.trim().length === 0) {
      throw new Error('El quiz requiere un id');
    }
    if (!props.title || props.title.trim().length === 0) {
      throw new Error('El quiz requiere un título');
    }
    if (!Array.isArray(props.questions) || props.questions.length === 0) {
      throw new Error('El quiz requiere al menos una pregunta');
    }
    const questions = props.questions.map((q) => Question.fromJSON(q));
    return new Quiz(props.id, props.title, questions, props.createdAt);
  }

  get questions(): readonly Question[] {
    return this._questions;
  }

  addQuestion(question: Question): void {
    this._questions.push(question);
  }

  questionAt(index: number): Question {
    const question = this._questions[index];
    if (!question) {
      throw new Error(`No existe la pregunta en el índice ${index}`);
    }
    return question;
  }

  toJSON(): QuizProps {
    return {
      id: this.id,
      title: this.title,
      questions: this._questions.map((q) => q.toJSON()),
      createdAt: this.createdAt,
    };
  }

  static fromJSON(props: QuizProps): Quiz {
    return Quiz.create(props);
  }
}
