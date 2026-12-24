import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createAvaraApp } from './bootstrap';
import { getEnv } from './config/env';

async function bootstrap() {
  const env = getEnv();
  const logger = new Logger('AvaraBootstrap');

  const app = await createAvaraApp({ attachRealtime: true, enableSwagger: true });

  const listenPort = env.PORT ?? env.API_PORT;
  const listenHost = env.HOST || (env.NODE_ENV === 'production' ? '::' : '0.0.0.0');
  await app.listen(listenPort, listenHost);
  logger.log(
    `AVARA Core API listening on ${listenHost}:${listenPort} (Swagger: /api/docs, Health: /healthz, WS: /ws/events)`,
  );
}

void bootstrap();
