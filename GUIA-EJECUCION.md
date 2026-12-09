# Guía de ejecución · Trivia Distribuida (2 nodos activo-pasivo)

Pasos en orden para levantar el sistema, probarlo y apagarlo.

---

## 0. Requisitos

| Herramienta | Versión |
|---|---|
| Docker Desktop / Docker Engine + Compose | actualizado |
| Node.js (solo si usas la opción local) | 24 o superior |
| Navegador moderno | Chrome / Edge / Firefox |

Abre una terminal en la raíz del proyecto:

```powershell
cd C:\Users\USUARIO\Desktop\MICROSERVICIOS-KAHOOT
```

---

## 1. Opción A — Ejecutar con Docker (recomendado)

### Paso 1. Construir y levantar los 2 nodos completos

Opción recomendada:

```bat
INICIAR_TODO.bat
```

O manualmente:

```powershell
docker compose up -d --build
```

También puedes copiar `.env.example` a `.env` para guardar IPs y URLs persistentes.

Esto levanta:

| Contenedor | Incluye | Frontend | API/WS |
|---|---|---|---|
| `trivia-node1` (activo) | Backend + Frontend + SQLite WAL | http://localhost:8081 | http://localhost:4001 |
| `trivia-node2` (pasivo) | Backend + Frontend + SQLite WAL | http://localhost:8082 | http://localhost:4002 |

Cada contenedor usa la imagen construida desde el `Dockerfile` raíz y arranca
backend + frontend con `deploy/node-entrypoint.mjs`.

`INICIAR_TODO.bat` detecta todas las IPv4 LAN reales, descarta interfaces virtuales
(Docker/WSL/Hyper-V/vEthernet/bridges/APIPA) y, si hay varias, permite elegir la IP
del QR. La lista se publica en `/join-info` del frontend del nodo activo (el QR y el enlace cambian de host/puerto tras un failover) y también puedes cambiarla en vivo desde
el selector **IP LAN para el QR** de la vista Host.

Si la detección no es correcta:

```bat
set JOIN_HOST=192.168.x.x
set JOIN_HOSTS=192.168.x.x,192.168.y.y
INICIAR_TODO.bat
```

Espera hasta ver en la terminal algo como:
`Nodo de trivia escuchando ... port: 4001 / 4002`.

### Paso 1b. Ejecutar en dos PCs distintas

Cada PC levanta un solo nodo completo, con `PEER_URL` apuntando a la IP LAN de la
otra máquina. No se usa proxy ni balanceador.

PC 1 (`192.168.1.10`), peer en PC 2 (`192.168.1.11`):

```bat
INICIAR_TODO.bat 1 192.168.1.11
```

PC 2 (`192.168.1.11`), peer en PC 1 (`192.168.1.10`):

```bat
INICIAR_TODO.bat 2 192.168.1.10
```

Abre PC 1 en `http://192.168.1.10:8081` y PC 2 en `http://192.168.1.11:8082`.
En **ambas PCs**, en una terminal elevada (Administrador), permite el tráfico entrante:

```bat
netsh advfirewall firewall add rule name="Trivia API" dir=in action=allow protocol=TCP localport=4001,4002
netsh advfirewall firewall add rule name="Trivia Web" dir=in action=allow protocol=TCP localport=8081,8082
```

Verifica la ruta P2P antes de jugar:

```powershell
# En PC 1 debe responder el nodo 2
Invoke-RestMethod http://192.168.1.11:4002/health | ConvertTo-Json

# En PC 2 debe responder el nodo 1
Invoke-RestMethod http://192.168.1.10:4001/health | ConvertTo-Json
```

El Smart Client recibe ambas APIs mediante `VITE_NODE1_URL`/`VITE_NODE2_URL` y ambas URLs de frontend mediante `VITE_NODE1_FRONTEND_URL`/`VITE_NODE2_FRONTEND_URL`, así
que el failover sigue siendo directo entre PCs. Consulta `/health` cada 1 s y solo
conmuta tras 3 fallos consecutivos; el backend espera 3 s sin latidos P2P antes de
promover al pasivo. Los motivos aparecen en **Diagnóstico → Logs** como
`timeout de health-check`, `error de red`, `WebSocket` o `Manual`.

### Paso 2. Verificar que los nodos están sanos

En **otra** terminal:

```powershell
Invoke-RestMethod http://localhost:4001/health | ConvertTo-Json
Invoke-RestMethod http://localhost:4002/health | ConvertTo-Json
```

Debes ver:

- `journalMode: "wal"` en ambos.
- Node1 con `role: "active"` y Node2 con `role: "passive"` (al inicio).
- `lastSeq` coincidente entre ambos tras unos segundos.

### Paso 3. Abrir la aplicación

Abre en el navegador:

```
http://localhost:8081
```

Para probar el frontend del segundo nodo: `http://localhost:8082`.

### Paso 4. Crear un quiz

1. Pestaña **Crear quiz**.
2. Escribe un título.
3. Completa al menos una pregunta con sus opciones, marca la opción correcta con el radio y define el tiempo (ms).
4. Pulsa **Crear quiz**.
5. La app cambia a la pestaña **Host**.

### Paso 5. Crear la sesión de host

1. En la pestaña **Host**, selecciona el quiz.
2. Pulsa **Crear sesión**.
3. Anota el **PIN** de 6 dígitos que aparece.

### Paso 6. Unir jugadores (usa otra ventana/incógnito)

> Importante: `playerId`, `host` y outbox se guardan en `localStorage`, que se comparte entre pestañas del mismo navegador. Para simular host + jugadores, usa **ventana normal para el host** y **ventana de incógnito (o otro navegador) para cada jugador**.

En la ventana del jugador:

1. Pestaña **Jugar**.
2. Introduce el **PIN** y un nombre.
3. Pulsa **Unirse**.
4. Repite en otra ventana de incógnito para un segundo jugador.

### Paso 7. Jugar

En la ventana del **Host**:

1. Pulsa **Iniciar** para lanzar la primera pregunta.
2. Los jugadores responden desde **Jugar** (verán el temporizador y las opciones).
3. Pulsa **Revelar** para mostrar la respuesta correcta y los puntos.
4. Pulsa **Siguiente pregunta** para continuar.
5. Pulsa **Finalizar** al terminar.

### Paso 8. Probar el failover (caos)

Con la partida en curso:

```powershell
docker compose stop node1
```

En la UI, pestaña **Diagnóstico**, observa:

- Cambio de nodo activo a `node2`.
- Entrada de failover `node1 -> node2`.
- Mensaje `RESUME_SESSION` con el `lastSeq`.
- El outbox se vacía (`PENDING` → `ACK`).

Reinicia el nodo caído:

```powershell
docker compose start node1
```

Node1 vuelve como **pasivo** y se sincroniza con Node2 (que sigue siendo líder).

### Paso 9. Apagar el sistema

```powershell
# Detener conservando los datos (volúmenes)
docker compose down

# Detener y borrar datos/base de datos
docker compose down -v
```

---

## 2. Opción B — Ejecutar en local (sin Docker)

### Paso 1. Instalar y compilar

```powershell
cd backend
npm install
npm run build

cd ..\frontend
npm install
npm run build
cd ..
```

### Paso 2. Terminal 1 — Nodo 1

```powershell
$env:NODE_ID='node1'
$env:PORT='4001'
$env:PEER_ID='node2'
$env:PEER_URL='http://localhost:4002'
$env:ROLE='active'
$env:DB_DIR='./data'
$env:QUIZ_DB_PATH='./data/node1-quiz.db'; $env:GAME_DB_PATH='./data/node1-game.db'; $env:SYNC_DB_PATH='./data/node1-sync.db'
node backend/dist/main.js
```

### Paso 3. Terminal 2 — Nodo 2

```powershell
$env:NODE_ID='node2'
$env:PORT='4002'
$env:PEER_ID='node1'
$env:PEER_URL='http://localhost:4001'
$env:ROLE='passive'
$env:DB_DIR='./data'
$env:QUIZ_DB_PATH='./data/node2-quiz.db'; $env:GAME_DB_PATH='./data/node2-game.db'; $env:SYNC_DB_PATH='./data/node2-sync.db'
node backend/dist/main.js
```

### Paso 4. Terminal 3 — Frontend

Opción de desarrollo:

```powershell
cd frontend
npm run dev
```

Abre http://localhost:5173.

O servir el build estático (sin Nginx):

```powershell
cd frontend
node server.mjs
```

Abre http://localhost:8080.

### Paso 5. Repetir los pasos 2 a 8 de la Opción A

La dinámica de juego y failover es la misma. Para simular caída local, cierra la terminal del **Nodo 1** (Ctrl+C) y observa la promoción del Nodo 2.

### Paso 6. Apagar

`Ctrl+C` en las 3 terminales.

---

## 3. Verificaciones rápidas (con el sistema levantado)

### 3.1 Test de dominio (no necesita servidores)

```powershell
cd backend; npm run build; cd ..
npm run test:domain
```

### 3.2 Smoke test end-to-end

Con los nodos arriba, apuntando al nodo **activo**:

```powershell
$env:BASE_URL='http://localhost:4001'
npm run smoke
```

Si Node1 está pasivo, usa el activo (por ejemplo Node2):

```powershell
$env:BASE_URL='http://localhost:4002'
npm run smoke
```

### 3.3 Chaos test automático (solo Docker)

```powershell
npm run chaos
```

El script detecta el nodo activo, crea una sesión y responde allí, detiene ese nodo, espera la promoción del pasivo, verifica `RESUME_SESSION` y reinicia el nodo detenido.

Con procesos locales, usa el modo manual:

```powershell
$env:MANAGE_DOCKER='false'
npm run chaos
# cuando lo indique, detén el Nodo 1 manualmente
```

---

## 4. Orden resumido (TL;DR)

1. `INICIAR_TODO.bat` (o `docker compose up -d --build`)
2. Abrir http://localhost:8081
3. **Crear quiz** → crear pregunta → guardar.
4. **Host** → seleccionar quiz → **Crear sesión** → anotar PIN.
5. Ventana incógnito → **Jugar** → PIN + nombre → **Unirse**.
6. Host → **Iniciar** → jugadores responden → **Revelar** → **Siguiente**.
7. `docker compose stop node1` para ver el failover en **Diagnóstico**.
8. `docker compose start node1` para reintegrar el nodo.
9. `DETENER_TODO.bat` para apagar conservando volúmenes.

---

## 5. Solución de problemas

| Problema | Causa / solución |
|---|---|
| `ExperimentalWarning: SQLite` en logs | Aviso normal de `node:sqlite` en Node 24; no es un error. |
| `role: passive` en el nodo que esperabas activo | Es normal: gana el término mayor. Consulta `/health` en ambos nodos. |
| Escrituras fallan con `409 NOT_LEADER` | Estás apuntando al pasivo. El Smart Client hace failover automático; también puedes usar el nodo activo. |
| El puerto 4001/4002/8081/8082 está ocupado | Detén el proceso anterior o cambia el mapeo en `docker-compose.yml`. |
| Dos pestañas muestran el mismo jugador | Usa incógnito u otro navegador: `localStorage` es compartido por origen. |
| El failover tarda unos segundos | Es intencional: 3 s de timeout P2P, health-check cada 1 s y 3 fallos consecutivos. Si el peer ya aparece activo, el cliente conmuta en el siguiente check. |
| El nodo conmuta aunque el proceso está vivo | Revisa `Último error de salud` en Diagnóstico; solo debe conmutar tras 3 fallos consecutivos. Si hay pérdida de paquetes real, revisa Wi-Fi/Firewall. |
| En 2 PCs el peer no responde | Verifica `NODE1_PEER_URL`/`NODE2_PEER_URL`, que ambas PCs estén en la misma LAN y que el Firewall permita TCP 4001/4002/8081/8082. |
| El QR usa una IP virtual de Docker/WSL/VirtualBox | Ejecuta con `INICIAR_TODO.bat` o define `JOIN_HOST`/`JOIN_HOSTS`; el selector de la vista Host también permite cambiarla. |
| Quiero empezar de cero | `docker compose down -v` (borra volúmenes) y vuelve a `up --build`. |
| Al reiniciar Node1 no recupera el liderazgo | Correcto: Node2 tiene término mayor y sigue como líder; Node1 queda pasivo y sincronizado. |

---

## 6. Puertos y variables

| Variable | Uso |
|---|---|
| `NODE_ID` | `node1` / `node2` |
| `PORT` | `4001` / `4002` |
| `PEER_ID` | id del nodo par |
| `PEER_URL` | URL HTTP del nodo par (canal P2P) |
| `NODE1_PEER_URL` / `NODE2_PEER_URL` | override por máquina del peer de cada nodo (2 PCs) |
| `ROLE` | `active` / `passive` inicial |
| `FRONTEND_PORT` | puerto interno del frontend dentro del contenedor (`8080`) |
| `PUBLIC_FRONTEND_PORT` | puerto host publicado (`8081` / `8082`) que se reporta en `/join-info` |
| `DB_DIR` | directorio de datos (`/data`) |
| `QUIZ_DB_PATH` / `GAME_DB_PATH` / `SYNC_DB_PATH` | rutas de las 3 SQLite WAL locales |
| `HEARTBEAT_INTERVAL_MS` | 500 por defecto |
| `HEARTBEAT_TIMEOUT_MS` | 3000 por defecto |
| `PEER_TIMEOUT_MS` | 1500 por defecto; timeout de cada request P2P |
| `JOIN_HOST` | IP/host LAN seleccionada que se publica en `/join-info` para el QR |
| `JOIN_HOSTS` | lista de IPs LAN disponibles para el selector de QR (`/join-info`) |
| `VITE_NODE1_URL` / `VITE_NODE2_URL` | endpoints API/WS del Smart Client (build del frontend) |
| `VITE_NODE1_FRONTEND_URL` / `VITE_NODE2_FRONTEND_URL` | frontend de cada nodo; si se omiten se infieren desde el API (4001→8081, 4002→8082) |
| `VITE_HEALTH_CHECK_INTERVAL_MS` | 1000 por defecto; intervalo del health-check |
| `VITE_HEALTH_CHECK_TIMEOUT_MS` | 1200 por defecto; timeout de cada health-check |
| `VITE_FAILOVER_FAILURE_THRESHOLD` | 3 por defecto; fallos consecutivos antes de conmutar |
| `VITE_REQUEST_TIMEOUT_MS` | 4000 por defecto; timeout de las peticiones normales |
| `VITE_WS_RECONNECT_BASE_MS` / `VITE_WS_RECONNECT_MAX_MS` | 500 / 5000 ms; backoff de reconexión WebSocket |

| Puerto host | Servicio |
|---|---|
| 4001 | Nodo 1: REST + WebSocket + P2P |
| 4002 | Nodo 2: REST + WebSocket + P2P |
| 8081 | Nodo 1: frontend estático Node (interno `8080`) |
| 8082 | Nodo 2: frontend estático Node (interno `8080`) |
| 5173 | Smart Client en modo `vite dev` (opcional) |
