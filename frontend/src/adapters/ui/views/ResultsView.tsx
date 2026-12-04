import type { PlayerIdentity, ScoreboardEntryModel } from '../../../domain/models';

interface Props {
  scoreboard: ScoreboardEntryModel[];
  player: PlayerIdentity;
}

export function ResultsView({ scoreboard, player }: Props) {
  const me = scoreboard.find((entry) => entry.playerId === player.playerId);
  const podium = scoreboard.slice(0, 3);

  return (
    <div className="results">
      <section className="card results-hero">
        <span className="label">Resultado final</span>
        <h2>¡Partida terminada!</h2>
        <p className="muted">
          {player.name} · PIN {player.pin}
        </p>
        <div className="results-self">
          <div>
            <span className="metric-label">Tu posición</span>
            <strong className="metric-value">#{me?.rank ?? '—'}</strong>
          </div>
          <div>
            <span className="metric-label">Puntos totales</span>
            <strong className="metric-value">{me?.score ?? 0}</strong>
          </div>
        </div>
      </section>

      <section className="card">
        <h3>Podio</h3>
        {podium.length === 0 ? (
          <p className="muted">Sin jugadores registrados.</p>
        ) : (
          <div className="podium">
            {podium.map((entry) => (
              <div key={entry.playerId} className={`podium-place place-${entry.rank}`}>
                <span className="podium-rank">#{entry.rank}</span>
                <span className="podium-name">{entry.name}</span>
                <span className="podium-score">{entry.score} pts</span>
              </div>
            ))}
          </div>
        )}

        <table className="table results-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Jugador</th>
              <th>Aciertos</th>
              <th>Puntos</th>
            </tr>
          </thead>
          <tbody>
            {scoreboard.map((entry) => (
              <tr
                key={entry.playerId}
                className={entry.playerId === player.playerId ? 'me' : ''}
              >
                <td>{entry.rank}</td>
                <td>{entry.name}</td>
                <td>{entry.correctAnswers}</td>
                <td className="strong">{entry.score}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="muted">Escanea el nuevo QR del host para jugar otra partida.</p>
      </section>
    </div>
  );
}
