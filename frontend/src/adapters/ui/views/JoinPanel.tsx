import { useState, type FormEvent } from 'react';
import type { TriviaAppController } from '../TriviaAppController';

interface Props {
  controller: TriviaAppController;
  initialPin: string;
  pending: boolean;
}

export function JoinPanel({ controller, initialPin, pending }: Props) {
  const [pin, setPin] = useState(initialPin);
  const [name, setName] = useState('');
  const prefilled = initialPin.length === 6;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || !pin.trim() || !name.trim()) return;
    try {
      await controller.joinSession(pin.trim(), name.trim());
    } catch {
      // El controlador ya expone el error en el banner global.
    }
  };

  return (
    <section className="card narrow join-card">
      <span className="label">Acceso a la trivia</span>
      <h2>Únete a la partida</h2>
      <p className="muted">
        {prefilled
          ? 'El PIN llegó desde el código QR. Solo escribe tu apodo.'
          : 'Ingresa el PIN que aparece en la pantalla del host.'}
      </p>

      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>PIN de la sesión</span>
          <input
            value={pin}
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            autoFocus={!prefilled}
            onChange={(event) =>
              setPin(event.target.value.replace(/\D/g, '').slice(0, 6))
            }
            placeholder="123456"
          />
        </label>
        <label className="field">
          <span>Tu apodo</span>
          <input
            value={name}
            maxLength={40}
            autoComplete="off"
            autoFocus={prefilled}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ada Lovelace"
          />
        </label>
        <button
          type="submit"
          className="big"
          disabled={pending || !pin.trim() || !name.trim()}
        >
          {pending ? 'Entrando…' : 'Entrar a la sala'}
        </button>
      </form>

      {prefilled && <p className="join-hint">PIN {initialPin} listo</p>}
    </section>
  );
}
