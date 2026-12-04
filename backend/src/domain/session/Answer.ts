export interface AnswerProps {
  eventId: string;
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
  /** Marca de tiempo del cliente (ms epoch). */
  submittedAt: number;
  /** Marca de tiempo de recepción en el nodo (ms epoch). */
  receivedAt: number;
  /** Latencia cliente -> servidor en ms. */
  latencyMs: number;
  isCorrect: boolean;
  points: number;
}

/**
 * Entidad Answer del agregado de sesión en vivo.
 * Lleva eventId para idempotencia y latencia para scoring justo.
 */
export class Answer {
  readonly props: AnswerProps;

  constructor(props: AnswerProps) {
    if (!props.eventId) throw new Error('Answer requiere eventId');
    if (!props.sessionId) throw new Error('Answer requiere sessionId');
    if (!props.playerId) throw new Error('Answer requiere playerId');
    this.props = { ...props };
  }

  get eventId(): string {
    return this.props.eventId;
  }

  get playerId(): string {
    return this.props.playerId;
  }

  get points(): number {
    return this.props.points;
  }

  toJSON(): AnswerProps {
    return { ...this.props };
  }

  static fromJSON(props: AnswerProps): Answer {
    return new Answer(props);
  }
}
