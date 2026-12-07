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

Esto levanta:

| Contenedor | Incluye | Frontend | API/WS |
|---|---|---|---|
| `trivia-node1` (activo) | Backend + Frontend + SQLite WAL | http://localhost:8081 | http://localhost:4001 |
| `trivia-node2` (pasivo) | Backend + Frontend + SQLite WAL | http://localhost:8082 | http://localhost:4002 |

Cada contenedor usa la imagen construida desde el `Dockerfile` raíz y arranca
backend + frontend con `deploy/node-entrypoint.mjs`.

`INICIAR_TODO.bat` detecta la IP LAN y la publica como `JOIN_HOST` para que el QR
del host sea accesible desde el celular. Si la IP detectada no es la correcta:

```bat
set JOIN_HOST=192.168.x.x
INICIAR_TODO.bat
```

Espera hasta ver en la terminal algo como:
`Nodo de trivia escuchando ... port: 4001 / 4002`.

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
$env:DB_PATH='./data/node1.db'
node backend/dist/main.js
```

### Paso 3. Terminal 2 — Nodo 2

```powershell
$env:NODE_ID='node2'
$env:PORT='4002'
$env:PEER_ID='node1'
$env:PEER_URL='http://localhost:4001'
$env:ROLE='passive'
$env:DB_PATH='./data/node2.db'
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

El script crea una sesión, responde, detiene Node1, espera la promoción de Node2, verifica `RESUME_SESSION` y reinicia Node1.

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
| El failover tarda ~1.5 s | Es el timeout configurado de heartbeat; es el comportamiento esperado. |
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
| `ROLE` | `active` / `passive` inicial |
| `FRONTEND_PORT` | puerto interno del frontend dentro del contenedor (`8080`) |
| `DB_DIR` | directorio de datos (`/data`) |
| `QUIZ_DB_PATH` / `GAME_DB_PATH` / `SYNC_DB_PATH` | rutas de las 3 SQLite WAL locales |
| `HEARTBEAT_INTERVAL_MS` | 500 por defecto |
| `HEARTBEAT_TIMEOUT_MS` | 1500 por defecto |
| `JOIN_HOST` | IP/host LAN que se publica en `/join-info` para el QR |
| `VITE_NODE1_URL` / `VITE_NODE2_URL` | endpoints del Smart Client (build del frontend) |

| Puerto host | Servicio |
|---|---|
| 4001 | Nodo 1: REST + WebSocket + P2P |
| 4002 | Nodo 2: REST + WebSocket + P2P |
| 8081 | Nodo 1: frontend estático Node (interno `8080`) |
| 8082 | Nodo 2: frontend estático Node (interno `8080`) |
| 5173 | Smart Client en modo `vite dev` (opcional) |
