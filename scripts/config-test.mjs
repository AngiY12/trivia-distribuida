import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadConfig } = require('../backend/dist/infrastructure/config/config.js');
const { LeaderElection } = require(
  '../backend/dist/services/sync-service/infrastructure/LeaderElection.js',
);

function section(name) {
  console.log(`\n[${name}]`);
}

section('Config backend: detección rápida por defecto');
const defaults = loadConfig({});
assert.equal(defaults.heartbeatIntervalMs, 500);
assert.equal(defaults.heartbeatTimeoutMs, 3000);
assert.equal(defaults.peerTimeoutMs, 1500);
assert.ok(
  defaults.heartbeatTimeoutMs > defaults.peerTimeoutMs,
  'el timeout de heartbeat debe superar el timeout de un request P2P',
);
console.log(
  `  heartbeat=${defaults.heartbeatIntervalMs}ms timeout=${defaults.heartbeatTimeoutMs}ms peer=${defaults.peerTimeoutMs}ms OK`,
);

section('Config backend: overrides por entorno');
const custom = loadConfig({
  HEARTBEAT_INTERVAL_MS: '750',
  HEARTBEAT_TIMEOUT_MS: '4000',
  PEER_TIMEOUT_MS: '2000',
});
assert.equal(custom.heartbeatIntervalMs, 750);
assert.equal(custom.heartbeatTimeoutMs, 4000);
assert.equal(custom.peerTimeoutMs, 2000);
console.log('  overrides OK');

section('LeaderElection: promoción exactamente al timeout');
let now = 1000;
const election = new LeaderElection('node2', 'passive', () => now, 3000, 0);
now += 2999;
assert.equal(election.checkTimeout().promoted, false);
assert.equal(election.role(), 'passive');
now += 2;
const promoted = election.checkTimeout();
assert.equal(promoted.promoted, true);
assert.equal(election.role(), 'active');
assert.equal(election.term(), 1);
console.log('  passive -> active tras 3001 ms, term=1 OK');

console.log('\nCONFIG TEST OK');
