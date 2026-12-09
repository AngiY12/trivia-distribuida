# Trivia Distribuida Activo-Pasivo · 2 Nodos sin Proxy

Aplicación web de trivia distribuida con **dos nodos independientes** (activo/pasivo), replicación P2P directa, base de datos local SQLite en **modo WAL**, y un **Smart Client (React SPA)** que enruta y hace failover directamente contra los endpoints de los nodos, **sin Nginx, HAProxy ni balanceador**.

Arquitectura: **Hexagonal / Clean Architecture** en backend y frontend.

---

## 1. Topología

```
                    ┌──────────────────────────────────────────┐
                    │  Smart Client SPA (React + Vite)         │
                    │  localStorage + IndexedDB outbox         │
                    │  Health 1 s · 3 fallos · Failover directo│
                    └───────────────┬───────────────┬──────────┘
                                    │ HTTP / WS     │ HTTP / WS
                          (sin proxy, cliente elige nodo)
                                    ▼               ▼
                    ┌───────────────────┐   ┌───────────────────┐
                    │ Nodo 1  :4001     │   │ Nodo 2  :4002     │
                    │ REST + WebSocket  │◄─►│ REST + WebSocket  │
                    │ SQLite WAL        │P2P│ SQLite WAL        │
                    │ Event log + snaps │   │ Event log + snaps │
                    └───────────────────┘   └───────────────────┘
                             Heartbeat P2P cada 500 ms
                             Timeout de líder 3 s
```

- **Node1** arranca como `active`; **Node2** como `passive` (configurable por `ROLE`).
- El canal P2P es directo nodo→nodo por HTTP (`/p2p/*`), sin intermediarios.
- El frontend se sirve con un servidor estático Node (`frontend/server.mjs`), no con Nginx.

---

## 2. Arquitectura limpia (capas)

### Backend (`backend/src`)

| Capa | Ubicación | Componentes |
|---|---|---|
| Dominio (0 dependencias) | `domain/` | `Quiz`, `Question`, `LiveSession`, `Player`, `Scoreboard`, `Answer`, `ScoreCalculator`, `IdempotencyGuard`, `StateReconciler` |
| Aplicación | `application/` | `ManageQuizUseCase`, `LiveSessionUseCase`, `SubmitAnswerUseCase`, `ResumeSessionUseCase`, `ConsensusReplicationUseCase`, `SessionProjectionService`, `EventBus`, puertos |
| Adaptadores | `adapters/` | `RestQuizController`, `RestSessionController`, `WebSocketSessionHandler`, `P2PReplicationReceiver`, `SqliteEventStore`, `SqliteQuizRepository`, `SqliteSnapshotRepository`, `HttpPeerTransport` |
| Infraestructura | `infrastructure/` | `SqliteDatabase` (WAL), `LeaderElection`, `HeartbeatScheduler`, `container`, `config`, `main` |

### Frontend (`frontend/src`)

| Capa | Ubicación | Componentes |
|---|---|---|
| Dominio cliente | `domain/` | Modelos de `Quiz`, `Session`, `Answer`, `OutboxItem`, `ClusterInfo`, scoreboard |
| Aplicación | `application/` | `ManageQuizClientUC`, `JoinAndAnswerUC`, `SyncOutboxUC`, `FailoverRecoveryUC`, puertos |
| Adaptadores | `adapters/` | `HttpQuizGateway`, `WsRealtimeClient`, `IndexedDbOutboxRepo`, `BrowserLocalStateStore`, `TriviaAppController` + vistas React |
| Infraestructura | `infrastructure/` | `config.ts`, `compositionRoot.ts` |

---

## 3. Requisitos implementados

### Dominio
- Agregado **Quiz** (`Quiz`, `Question`).
- Agregado **LiveSession**: PIN, estado (`LOBBY | QUESTION | REVEAL | ENDED`), `questionEndsAt`, `Player`, `Scoreboard`, `Answer` con `eventId`, `submittedAt`, `receivedAt` y `latencyMs`.
- **ScoreCalculator**: puntos justos por tiempo (`500 + 500·fracciónRestante`, incorrecta = 0). Usa el instante de recepción del servidor para evitar manipulación del reloj.
- **IdempotencyGuard**: deduplicación por `eventId`.
- **StateReconciler**: aplicación/replay determinista de eventos.

### Aplicación
- Backend: `ManageQuizUseCase`, `LiveSessionUseCase`, `SubmitAnswerUseCase`, `ResumeSessionUseCase`, `ConsensusReplicationUseCase`.
- Frontend: `ManageQuizClientUC`, `JoinAndAnswerUC`, `SyncOutboxUC`, `FailoverRecoveryUC`.

### Adaptadores
- Backend: `RestQuizController`, `WebSocketSessionHandler`, `P2PReplicationReceiver`, repositorios SQLite y cliente P2P HTTP.
- Frontend: controladores de UI, `HttpQuizGateway`, `WsRealtimeClient`, `IndexedDbOutboxRepo`, `BrowserLocalStateStore`.

### Infraestructura
- SQLite por nodo en **WAL** (`PRAGMA journal_mode = WAL;`), tablas de quizzes, **event log por `seq`** y **snapshots**.
- HTTP REST + WebSocket en cada nodo.
- Canal P2P con **heartbeat cada 500 ms** `{ nodeId, role, term, lastSeq }`.
- **Promoción automática a líder tras 3 s sin latidos exitosos** y desempate determinista anti split-brain (mayor término; a igual término gana el `nodeId` menor).
- Smart Client con persistencia `localStorage` + `IndexedDB` (`sessionId`, `matchId`, `playerId`, `lastReceivedSeq`, outbox `PENDING | ACK`).
- **Health-check cada 1 s con 3 fallos consecutivos** antes de conmutar, para tolerar picos de latencia/carga; **failover transparente** con `RESUME_SESSION(lastReceivedSeq)`.
- `docker-compose.yml` levanta Node1 y Node2 de forma independiente.

---

## 4. Consenso y replicación

1. Solo el líder (`active`) acepta escrituras y asigna `seq = lastSeq + 1`.
2. Cada escritura se persiste localmente y se publica por WebSocket.
3. El líder replica al pasivo de forma asíncrona (`POST /p2p/events`) con reintentos en cada heartbeat.
4. El pasivo aplica eventos contiguos; si detecta un gap, se re-sincroniza.
5. Cada nodo envía un heartbeat cada 500 ms; si un pasivo pasa 3 s sin latidos exitosos, se promueve (`term + 1`).
6. En split-brain, el log del líder con mayor término es autoritativo. El nodo degradado a pasivo **fusiona sus eventos divergentes** (`POST /p2p/merge`, re-secuenciación) y luego adopta el log del líder.
7. El cliente envía `RESUME_SESSION(sessionId, lastReceivedSeq)` al nodo nuevo y aplica los eventos que faltan; el outbox reintenta respuestas `PENDING`.

---

## 5. Ejecución con Docker

Recomendado:

```bat
INICIAR_TODO.bat
```

o manualmente:

```bash
docker compose up -d --build
```

Para overrides persistentes, copia `.env.example` a `.env` y ajusta IPs/URLs.

| Contenedor | Incluye | Frontend | API/WS |
|---|---|---|---|
| `trivia-node1` (activo) | Backend + Frontend + SQLite WAL | http://localhost:8081 | http://localhost:4001 |
| `trivia-node2` (pasivo) | Backend + Frontend + SQLite WAL | http://localhost:8082 | http://localhost:4002 |

Ambos nodos usan la misma imagen, construida desde el `Dockerfile` raíz. El
`deploy/node-entrypoint.mjs` arranca backend y frontend dentro de cada contenedor.

Health:

```bash
curl http://localhost:4001/health
curl http://localhost:4002/health
curl http://localhost:4001/api/cluster
```

`INICIAR_TODO.bat` detecta todas las IPv4 LAN reales y descarta interfaces virtuales
(Docker, WSL, Hyper-V, vEthernet, bridges, loopback y APIPA `169.254.x.x`). Si hay
varias IPs válidas, muestra un selector antes de arrancar. La lista también se publica
en `/join-info` del **frontend del nodo activo**; así el QR y el enlace de ingreso siguen funcionando tras un failover. La vista **Host** permite cambiar la IP del QR en vivo con el selector
**IP LAN para el QR**.

Si la detección no es correcta, define la IP y la lista manualmente:

```bat
set JOIN_HOST=192.168.x.x
set JOIN_HOSTS=192.168.x.x,192.168.y.y
INICIAR_TODO.bat
```

### 5.1 Dos máquinas físicas (Nodo 1 + Nodo 2, sin proxy)

Cada PC ejecuta un único contenedor con backend + frontend + SQLite WAL. El peer se
apunta directamente a la IP LAN de la otra PC; no hay proxy ni balanceador.

PC 1 (`192.168.1.10`), peer en PC 2 (`192.168.1.11`):

```bat
INICIAR_TODO.bat 1 192.168.1.11
```

PC 2 (`192.168.1.11`), peer en PC 1 (`192.168.1.10`):

```bat
INICIAR_TODO.bat 2 192.168.1.10
```

El script configura `PEER_URL`, `VITE_NODE1_URL`, `VITE_NODE2_URL`, `VITE_NODE1_FRONTEND_URL`, `VITE_NODE2_FRONTEND_URL` y `JOIN_HOST` con
esas IPs. Abre el frontend de PC 1 en `http://192.168.1.10:8081` o el de PC 2 en
`http://192.168.1.11:8082`.

En **ambas PCs**, en una terminal elevada (Administrador), permite el tráfico entrante:

```bat
netsh advfirewall firewall add rule name="Trivia API" dir=in action=allow protocol=TCP localport=4001,4002
netsh advfirewall firewall add rule name="Trivia Web" dir=in action=allow protocol=TCP localport=8081,8082
```

Verifica la ruta P2P desde cada PC antes de abrir el navegador:

```powershell
# En PC 1 debe responder el nodo 2
Invoke-RestMethod http://192.168.1.11:4002/health | ConvertTo-Json

# En PC 2 debe responder el nodo 1
Invoke-RestMethod http://192.168.1.10:4001/health | ConvertTo-Json
```

El Smart Client tolera picos de red: consulta `/health` cada 1 s y solo conmuta tras
3 fallos consecutivos; si el peer ya se declara activo, conmuta en el siguiente check. El backend mantiene el pasivo sin promover durante 3 s sin
latidos P2P. Los motivos quedan registrados en **Diagnóstico → Logs** como
`timeout de health-check`, `error de red`, `WebSocket` o `Manual`.

Alternativa manual en PC 1:

```bat
set JOIN_HOST=192.168.1.10
set JOIN_HOSTS=192.168.1.10
set NODE1_PEER_URL=http://192.168.1.11:4002
set VITE_NODE1_URL=http://192.168.1.10:4001
set VITE_NODE2_URL=http://192.168.1.11:4002
docker compose up -d --build node1
```

En PC 2 cambia `NODE2_PEER_URL=http://192.168.1.10:4001`, `JOIN_HOST=192.168.1.11`,
`VITE_NODE1_URL=http://192.168.1.10:4001`, `VITE_NODE2_URL=http://192.168.1.11:4002`
y levanta `node2`.

Datos persistentes en los volúmenes `node1-data` y `node2-data`; `DETENER_TODO.bat`
los conserva. Para borrarlos: `docker compose down -v`.

---

## 6. Ejecución local (sin Docker)

Requisitos: Node.js 24+.

```bash
# Build
cd backend && npm install && npm run build
cd ../frontend && npm install && npm run build
```

Terminal 1 — Nodo 1:

```powershell
$env:NODE_ID='node1'; $env:PORT='4001'; $env:PEER_ID='node2'
$env:PEER_URL='http://localhost:4002'; $env:ROLE='active'; $env:DB_DIR='./data'
$env:QUIZ_DB_PATH='./data/node1-quiz.db'; $env:GAME_DB_PATH='./data/node1-game.db'; $env:SYNC_DB_PATH='./data/node1-sync.db'
node backend/dist/main.js
```

Terminal 2 — Nodo 2:

```powershell
$env:NODE_ID='node2'; $env:PORT='4002'; $env:PEER_ID='node1'
$env:PEER_URL='http://localhost:4001'; $env:ROLE='passive'; $env:DB_DIR='./data'
$env:QUIZ_DB_PATH='./data/node2-quiz.db'; $env:GAME_DB_PATH='./data/node2-game.db'; $env:SYNC_DB_PATH='./data/node2-sync.db'
node backend/dist/main.js
```

Terminal 3 — Frontend (dev):

```bash
cd frontend && npm run dev   # http://localhost:5173
```

o servir el build:

```bash
node frontend/server.mjs     # http://localhost:8080
```

Variables del frontend (build): `VITE_NODE1_URL`, `VITE_NODE2_URL`, `VITE_NODE1_FRONTEND_URL`, `VITE_NODE2_FRONTEND_URL` (por defecto
`http://localhost:4001` y `http://localhost:4002`). Tolerancia de salud:
`VITE_HEALTH_CHECK_INTERVAL_MS=1000`, `VITE_HEALTH_CHECK_TIMEOUT_MS=1200`,
`VITE_FAILOVER_FAILURE_THRESHOLD=3`, `VITE_REQUEST_TIMEOUT_MS=4000`; reconexión WS `VITE_WS_RECONNECT_BASE_MS=500` / `VITE_WS_RECONNECT_MAX_MS=5000`.

---

## 7. Pruebas

### 7.1 Dominio (rápido, sin servidores)

```bash
cd backend && npm run build
cd .. && npm run test:domain
```

Verifica scoring por tiempo, idempotencia y replay/deduplicación del `StateReconciler`.

### 7.2 Smoke end-to-end

Con ambos nodos levantados:

```bash
# Contra el nodo activo
$env:BASE_URL='http://localhost:4001'; npm run smoke
```

El script crea un quiz, una sesión, une jugadores, inicia pregunta, responde, comprueba idempotencia, revela y verifica el `resume`.

### 7.3 Chaos test automático (failover real)

Con `docker compose up` corriendo:

```bash
npm run chaos
```

El script:
1. Detecta el nodo activo y crea la sesión/respuesta allí.
2. Espera la replicación al pasivo.
3. Detiene el contenedor del nodo activo (`docker compose stop nodeX`).
4. Espera la promoción del pasivo (~3-4 s + margen de 6 s).
5. Ejecuta `RESUME_SESSION(lastReceivedSeq)` contra el nodo promovido y comprueba que la respuesta sobrevivió.
6. Reinicia el nodo detenido y verifica que el nodo promovido sigue siendo el líder.

Para no gestionar Docker desde el script:

```bash
$env:MANAGE_DOCKER='false'; npm run chaos
# detén node1 manualmente cuando el script lo indique
```

### 7.4 Chaos manual

1. Abre http://localhost:8081 y crea un quiz / host / jugador.
2. Inicia una pregunta y responde.
3. `docker compose stop node1`.
4. Observa en la pestaña **Diagnóstico**: nuevo nodo activo, `FAILOVER node1 -> node2`, log `RESUME_SESSION` y outbox en `ACK`.
5. `docker compose start node1` y verifica que Node1 vuelve como pasivo sin perder el `lastSeq`.

---

## 8. API principal

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del nodo (rol, término, `lastSeq`, WAL) |
| GET | `/api/cluster` | Estado de clúster y peer |
| POST | `/api/quizzes` | Crear quiz (líder) |
| GET | `/api/quizzes` | Listar quizzes |
| GET | `/api/quizzes/:id` | Obtener quiz |
| POST | `/api/sessions` | Crear sesión (genera PIN) |
| POST | `/api/sessions/join` | Unirse con PIN |
| GET | `/api/sessions/:id` | Estado proyectado |
| GET | `/api/sessions/:id/resume?since=seq` | `RESUME_SESSION` |
| POST | `/api/sessions/:id/start` | Iniciar/siguiente pregunta |
| POST | `/api/sessions/:id/reveal` | Revelar respuesta |
| POST | `/api/sessions/:id/end` | Finalizar sesión |
| POST | `/api/sessions/:id/answers` | Enviar respuesta (idempotente) |
| GET | `/api/sessions/:id/scoreboard` | Marcador |
| WS | `/ws?sessionId=&since=` | Eventos en tiempo real |
| POST | `/p2p/heartbeat` | Latido P2P |
| POST | `/p2p/events` | Replicación de eventos |
| POST | `/p2p/merge` | Re-secuenciar eventos divergentes |
| GET | `/p2p/all` | Log completo (sync) |
| GET | `/p2p/state` | Estado del peer |

Las escrituras en un nodo pasivo responden `409 NOT_LEADER`; el Smart Client hace failover y reintenta.

---

## 9. Decisiones y límites

- **Replicación asíncrona**: existe una ventana mínima de pérdida si el líder muere antes de replicar. El outbox del cliente y la reconciliación al rejoin mitigan el impacto.
- **Anti split-brain**: gana el término mayor; a igual término, el `nodeId` lexicográficamente menor. El seguidor fusiona eventos divergentes antes de adoptar el log autoritativo.
- **Snapshots**: cada 25 eventos globales por sesión y al finalizar; el replay parte del último snapshot.
- **Scoring**: servidor-autoritativo (`receivedAt`), latencia cliente→servidor almacenada en la respuesta.
- **Sin proxy**: el cliente mantiene la lista de nodos y conmuta su índice activo; no hay capa intermedia de enrutamiento.

---

## 10. Estructura del repositorio

```
.
├── backend/                 # Backend de cada nodo
│   ├── src/
│   │   ├── services/        # quiz-service, game-service, sync-service
│   │   ├── infrastructure/  # configuración
│   │   ├── shared/
│   │   ├── container.ts
│   │   └── main.ts
│   └── package.json
├── frontend/                # Smart Client SPA
│   ├── src/
│   ├── server.mjs           # estático, sin Nginx
│   └── package.json
├── deploy/
│   ├── node-entrypoint.mjs  # supervisor backend + frontend
│   └── lan-info.mjs         # detección/filtrado de IPv4 LAN para el QR
├── scripts/
│   ├── select-lan-ip.ps1    # selector de IP LAN (JOIN_HOST/JOIN_HOSTS)
│   ├── domain-test.mjs
│   ├── smoke.mjs
│   └── chaos-test.mjs
├── Dockerfile               # imagen única de nodo completo
├── docker-compose.yml       # node1 y node2
├── .env.example             # overrides para 1 PC o 2 PCs
└── README.md
```
