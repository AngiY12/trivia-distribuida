import { useEffect, useState } from 'react';
import type { TriviaAppController, AppState } from './adapters/ui/TriviaAppController';
import { CreateQuizView } from './adapters/ui/views/CreateQuizView';
import { HostView } from './adapters/ui/views/HostView';
import { PlayView } from './adapters/ui/views/PlayView';
import { DiagnosticsView } from './adapters/ui/views/DiagnosticsView';

type Tab = 'play' | 'host' | 'create' | 'diagnostics';

function isQrMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).has('pin');
  } catch {
    return false;
  }
}

export function App({ controller }: { controller: TriviaAppController }) {
  const [state, setState] = useState<AppState>(controller.getState());
  const [qrMode] = useState(isQrMode);
  const [tab, setTab] = useState<Tab>(() => {
    if (isQrMode()) return 'play';
    const initial = controller.getState();
    if (initial.host && !initial.player) return 'host';
    return 'play';
  });

  useEffect(() => {
    const unsubscribe = controller.subscribe(setState);
    void controller.init();
    return unsubscribe;
  }, [controller]);

  const runtime = state.runtime;
  const backupActive =
    runtime.activeNodeIndex === 1 || runtime.activeNodeId === 'node2';
  const themeClass = backupActive ? 'theme-backup' : 'theme-primary';
  const nodeBadge = backupActive ? 'Nodo 2 · Respaldo Activo' : 'Nodo 1 · Primario';
  const roleClass =
    runtime.role === 'active' ? 'badge ok' : runtime.role === 'passive' ? 'badge warn' : 'badge';

  useEffect(() => {
    document.body.dataset.theme = backupActive ? 'backup' : 'primary';
    return () => {
      document.body.removeAttribute('data-theme');
    };
  }, [backupActive]);

  return (
    <div className={`app ${themeClass}`}>
      <div className="sticky-shell">
        <header className={qrMode ? 'topbar minimal' : 'topbar'}>
          <div className="brand">
            <h1>{qrMode ? 'Trivia' : 'Trivia Distribuida'}</h1>
            {!qrMode && (
              <p className="subtitle">2 nodos activo-pasivo · Smart Client sin proxy</p>
            )}
          </div>
          {qrMode ? (
            <div className="status-strip">
              <span className={backupActive ? 'badge backup' : 'badge primary'}>
                {nodeBadge}
              </span>
              {state.player ? (
                <span className={state.wsConnected ? 'badge ok' : 'badge warn'}>
                  {state.wsConnected ? 'En vivo' : 'Reconectando…'}
                </span>
              ) : (
                <span className="badge">Acceso</span>
              )}
              {state.player && <span className="badge">PIN {state.player.pin}</span>}
            </div>
          ) : (
            <div className="status-strip">
              <span className={backupActive ? 'badge backup' : 'badge primary'}>
                {nodeBadge}
              </span>
              <span className={runtime.online ? 'badge ok' : 'badge danger'}>
                {runtime.online ? 'ONLINE' : 'OFFLINE'}
              </span>
              <span className={roleClass}>{runtime.role.toUpperCase()}</span>
              <span className="badge">nodo: {runtime.activeNodeId}</span>
              <span className="badge">term: {runtime.term}</span>
              <span className="badge">seq: {runtime.lastSeq}</span>
              <span className={state.wsConnected ? 'badge ok' : 'badge warn'}>
                WS {state.wsConnected ? 'on' : 'off'}
              </span>
            </div>
          )}
        </header>

        {!qrMode && (
          <nav className="tabs">
            <button
              className={tab === 'play' ? 'tab active' : 'tab'}
              onClick={() => setTab('play')}
            >
              Jugar
            </button>
            <button
              className={tab === 'host' ? 'tab active' : 'tab'}
              onClick={() => setTab('host')}
            >
              Host
            </button>
            <button
              className={tab === 'create' ? 'tab active' : 'tab'}
              onClick={() => setTab('create')}
            >
              Crear quiz
            </button>
            <button
              className={tab === 'diagnostics' ? 'tab active' : 'tab'}
              onClick={() => setTab('diagnostics')}
            >
              Diagnóstico
            </button>
          </nav>
        )}
      </div>

      {state.error && (
        <div className="banner error">
          <span>{state.error}</span>
          <button type="button" className="ghost small" onClick={() => controller.clearError()}>
            Cerrar
          </button>
        </div>
      )}

      <main>
        {qrMode ? (
          <PlayView controller={controller} state={state} />
        ) : (
          <>
            {tab === 'play' && <PlayView controller={controller} state={state} />}
            {tab === 'host' && (
              <HostView controller={controller} state={state} onNavigate={setTab} />
            )}
            {tab === 'create' && (
              <CreateQuizView
                controller={controller}
                state={state}
                onCreated={() => setTab('host')}
              />
            )}
            {tab === 'diagnostics' && (
              <DiagnosticsView controller={controller} state={state} />
            )}
          </>
        )}
      </main>

      {!qrMode && (
        <footer className="footer">
          <span>Nodo 1 :4001 / FE :8081 | Nodo 2 :4002 / FE :8082</span>
          <span>
            Failover directo cliente→nodo · health{' '}
            {(runtime.healthCheckIntervalMs / 1000).toFixed(1)} s ·{' '}
            {runtime.healthFailureThreshold} fallos · timeout P2P 3 s
          </span>
        </footer>
      )}
    </div>
  );
}
