import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { createAvaraApp } from './bootstrap';

let readyFastifyPromise: Promise<FastifyInstance> | null = null;

async function getReadyFastify(): Promise<FastifyInstance> {
  if (!readyFastifyPromise) {
    readyFastifyPromise = (async () => {
      const app = await createAvaraApp({ attachRealtime: false, enableSwagger: false });
      await app.init();
      const fastify = app.getHttpAdapter().getInstance();
      await fastify.ready();
      return fastify;
    })();
  }
  return readyFastifyPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const fastify = await getReadyFastify();
  fastify.server.emit('request', req, res);
}
