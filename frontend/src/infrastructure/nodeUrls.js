const FRONTEND_PORT_BY_NODE = {
  node1: '8081',
  node2: '8082',
};

const API_PORT_TO_FRONTEND_PORT = {
  '4001': '8081',
  '4002': '8082',
};

export function normalizeBaseUrl(value) {
  const normalized = String(value ?? '').trim().replace(/\/+$/, '');
  return normalized.length > 0 ? normalized : '';
}

/**
 * Resuelve el frontend que corresponde a un nodo. Se puede forzar con
 * VITE_NODE*_FRONTEND_URL; si no, se infiere desde la URL del API
 * (4001 -> 8081, 4002 -> 8082) para soportar localhost y LAN.
 */
export function resolveFrontendUrl(nodeId, apiBaseUrl, explicitUrl) {
  const explicit = normalizeBaseUrl(explicitUrl);
  if (explicit) return explicit;

  try {
    const url = new URL(apiBaseUrl);
    const mappedPort =
      API_PORT_TO_FRONTEND_PORT[url.port] ?? FRONTEND_PORT_BY_NODE[nodeId];
    if (mappedPort) url.port = mappedPort;
    url.pathname = '/';
    url.search = '';
    url.hash = '';
    return normalizeBaseUrl(url.toString());
  } catch {
    return '';
  }
}
