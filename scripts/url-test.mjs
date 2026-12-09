import assert from 'node:assert/strict';
import {
  normalizeBaseUrl,
  resolveFrontendUrl,
} from '../frontend/src/infrastructure/nodeUrls.js';

function section(name) {
  console.log(`\n[${name}]`);
}

section('resolveFrontendUrl: localhost y LAN');
assert.equal(
  resolveFrontendUrl('node1', 'http://localhost:4001'),
  'http://localhost:8081',
);
assert.equal(
  resolveFrontendUrl('node2', 'http://localhost:4002'),
  'http://localhost:8082',
);
assert.equal(
  resolveFrontendUrl('node1', 'http://192.168.1.10:4001'),
  'http://192.168.1.10:8081',
);
assert.equal(
  resolveFrontendUrl('node2', 'http://192.168.1.11:4002'),
  'http://192.168.1.11:8082',
);
console.log('  4001->8081 y 4002->8082 OK');

section('resolveFrontendUrl: override explícito');
assert.equal(
  resolveFrontendUrl('node2', 'http://192.168.1.11:4002', 'https://trivia.local/'),
  'https://trivia.local',
);
assert.equal(normalizeBaseUrl(' http://host:9000/// '), 'http://host:9000');
console.log('  override y normalización OK');

section('resolveFrontendUrl: URL inválida');
assert.equal(resolveFrontendUrl('node1', 'no-es-url'), '');
console.log('  fallback seguro OK');

console.log('\nURL TEST OK');
