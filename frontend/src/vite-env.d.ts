/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_NODE1_URL?: string;
  readonly VITE_NODE2_URL?: string;
  readonly VITE_NODE1_FRONTEND_URL?: string;
  readonly VITE_NODE2_FRONTEND_URL?: string;
  readonly VITE_REQUEST_TIMEOUT_MS?: string;
  readonly VITE_HEALTH_CHECK_INTERVAL_MS?: string;
  readonly VITE_HEALTH_CHECK_TIMEOUT_MS?: string;
  readonly VITE_FAILOVER_FAILURE_THRESHOLD?: string;
  readonly VITE_WS_RECONNECT_BASE_MS?: string;
  readonly VITE_WS_RECONNECT_MAX_MS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
