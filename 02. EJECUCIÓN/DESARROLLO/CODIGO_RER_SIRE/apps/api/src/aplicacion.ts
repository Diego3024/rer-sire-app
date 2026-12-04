import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import helmet from 'helmet';
import { AppModule } from './app.module';

export function configurar(app: NestExpressApplication): INestApplication {
  // Detrás del proxy de Render la IP real llega en X-Forwarded-For (CONFIAR_PROXY=1).
  app.set('trust proxy', process.env.CONFIAR_PROXY === '1' ? 1 : 'loopback');
  app.disable('x-powered-by');
  const esHttpLocal = process.env.COOKIE_SEGURA === 'false';
  app.use(
    helmet(
      esHttpLocal
        ? {
            hsts: false,
            crossOriginOpenerPolicy: false,
            contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
          }
        : { hsts: { maxAge: 31_536_000, includeSubDomains: true } },
    ),
  );
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '100kb' });
  app.setGlobalPrefix('api');
  servirPantallas(app);
  return app;
}

export async function crearAplicacion(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  app.enableShutdownHooks();
  return configurar(app);
}

/**
 * Despliegue (A27): la misma API entrega las pantallas ya construidas (WEB_DIST). Así el navegador ve un solo
 * origen y la cookie de refresco, que es SameSite=Strict, sigue funcionando.
 */
function servirPantallas(app: NestExpressApplication) {
  const carpeta = process.env.WEB_DIST;
  if (!carpeta || !existsSync(path.join(carpeta, 'index.html'))) return;
  app.useStaticAssets(carpeta, { index: false, maxAge: '1y', immutable: true, setHeaders: (res, archivo) => {
    if (archivo.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
  } });
  const indice = path.join(carpeta, 'index.html');
  app.use((req: Request, res: Response, siguiente: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return siguiente();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indice);
  });
}
