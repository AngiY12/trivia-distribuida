export interface PlayerProps {
  id: string;
  name: string;
  score: number;
  joinedAt: number;
  connected: boolean;
}

/**
 * Entidad Player. El puntaje es parte del estado de la sesión, no del quiz.
 */
export class Player {
  readonly id: string;
  readonly name: string;
  private _score: number;
  readonly joinedAt: number;
  private _connected: boolean;

  constructor(props: PlayerProps) {
    if (!props.id) throw new Error('Player requiere id');
    if (!props.name || props.name.trim().length === 0) throw new Error('Player requiere nombre');
    this.id = props.id;
    this.name = props.name.trim();
    this._score = props.score;
    this.joinedAt = props.joinedAt;
    this._connected = props.connected;
  }

  get score(): number {
    return this._score;
  }

  get connected(): boolean {
    return this._connected;
  }

  addPoints(points: number): void {
    if (points < 0) throw new Error('Los puntos no pueden ser negativos');
    this._score += points;
  }

  setConnected(connected: boolean): void {
    this._connected = connected;
  }

  toJSON(): PlayerProps {
    return {
      id: this.id,
      name: this.name,
      score: this._score,
      joinedAt: this.joinedAt,
      connected: this._connected,
    };
  }

  static fromJSON(props: PlayerProps): Player {
    return new Player(props);
  }
}
