export interface AnswerProps {
  eventId: string;
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
  submittedAt: number;
  receivedAt: number;
  latencyMs: number;
  isCorrect: boolean;
  points: number;
}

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
