export interface QuestionProps {
  id: string;
  text: string;
  options: string[];
  correctOptionIndex: number;
  timeLimitMs: number;
}

/**
 * Entidad de dominio pura. No depende de frameworks, bases de datos ni red.
 */
export class Question {
  readonly id: string;
  readonly text: string;
  readonly options: readonly string[];
  readonly correctOptionIndex: number;
  readonly timeLimitMs: number;

  constructor(props: QuestionProps) {
    if (!props.id || props.id.trim().length === 0) {
      throw new Error('La pregunta requiere un id');
    }
    if (!props.text || props.text.trim().length === 0) {
      throw new Error('La pregunta requiere un enunciado');
    }
    if (!Array.isArray(props.options) || props.options.length < 2) {
      throw new Error('La pregunta requiere al menos 2 opciones');
    }
    if (
      !Number.isInteger(props.correctOptionIndex) ||
      props.correctOptionIndex < 0 ||
      props.correctOptionIndex >= props.options.length
    ) {
      throw new Error('correctOptionIndex fuera de rango');
    }
    if (!Number.isFinite(props.timeLimitMs) || props.timeLimitMs <= 0) {
      throw new Error('timeLimitMs debe ser positivo');
    }
    this.id = props.id;
    this.text = props.text;
    this.options = [...props.options];
    this.correctOptionIndex = props.correctOptionIndex;
    this.timeLimitMs = props.timeLimitMs;
  }

  isCorrect(optionIndex: number): boolean {
    return optionIndex === this.correctOptionIndex;
  }

  toJSON(): QuestionProps {
    return {
      id: this.id,
      text: this.text,
      options: [...this.options],
      correctOptionIndex: this.correctOptionIndex,
      timeLimitMs: this.timeLimitMs,
    };
  }

  static fromJSON(props: QuestionProps): Question {
    return new Question(props);
  }
}
