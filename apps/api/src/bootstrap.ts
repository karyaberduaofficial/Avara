import 'reflect-metadata';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { getEnv } from './config/env';
import { RealtimeService } from './modules/realtime/realtime.service';

export interface CreateAvaraAppOptions {
  attachRealtime?: boolean;
  enableSwagger?: boolean;
}

export async function createAvaraApp(
  options: CreateAvaraAppOptions = {},
): Promise<NestFastifyApplication> {
  const { attachRealtime = true, enableSwagger = true } = options;
  const env = getEnv();

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true, bodyLimit: 12 * 1024 * 1024 }),
    { rawBody: true },
  );

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });
  await app.register(cookie);

  const allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'healthz', method: RequestMethod.GET }],
  });

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AVARA Smart Building Ecosystem API')
      .setDescription('Core REST API for AVARA Living (Mobile) & AVARA Management (Web)')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  if (attachRealtime) {
    const realtime = app.get(RealtimeService);
    realtime.attach(app.getHttpServer());
  }

  return app;
}
