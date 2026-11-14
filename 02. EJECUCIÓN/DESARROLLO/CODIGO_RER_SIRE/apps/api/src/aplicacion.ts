import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';

export function configurar(app: NestExpressApplication): INestApplication {
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(helmet({ hsts: { maxAge: 31_536_000, includeSubDomains: true } }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '100kb' });
  app.setGlobalPrefix('api');
  return app;
}

export async function crearAplicacion(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  app.enableShutdownHooks();
  return configurar(app);
}
