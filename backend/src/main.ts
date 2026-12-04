import { buildApplication } from './infrastructure/container';
import { loadConfig } from './infrastructure/config/config';

const config = loadConfig();
const application = buildApplication(config);

application.start();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  application.logger.info('Apagado solicitado', { signal });
  try {
    await application.stop();
    process.exit(0);
  } catch (error) {
    application.logger.error('Error durante el apagado', { error: String(error) });
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  application.logger.error('unhandledRejection', { reason: String(reason) });
});

process.on('uncaughtException', (error) => {
  application.logger.error('uncaughtException', {
    message: error.message,
    stack: error.stack,
  });
});
