import { Inject, Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import PgBoss from 'pg-boss';
import { CONFIG, Config } from '../config';

export const COLA_DESCARGA_SIRE = 'descargar-sire';
export const COLA_PRUEBA_SIRE = 'probar-sire';

export interface ResultadoPruebaSire {
  ok: boolean;
  autenticacion: { ok: boolean; detalle: string };
  autorizacion: { ok: boolean; detalle: string };
}

/** Cola de trabajos en PostgreSQL (ADR-03). La API encola; el worker atiende. */
@Injectable()
export class ColaService implements OnModuleDestroy {
  private boss: PgBoss | null = null;
  private iniciando: Promise<PgBoss> | null = null;
  private readonly log = new Logger('Cola');

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  private iniciar(): Promise<PgBoss> {
    this.iniciando ??= (async () => {
      const boss = new PgBoss({ connectionString: this.config.databaseUrl, schema: 'pgboss', max: 2, supervise: false, schedule: false });
      boss.on('error', (e) => this.log.error(e.message));
      await boss.start();
      await boss.createQueue(COLA_DESCARGA_SIRE);
      await boss.createQueue(COLA_PRUEBA_SIRE);
      this.boss = boss;
      return boss;
    })();
    return this.iniciando;
  }

  async encolarDescarga(loteId: string): Promise<void> {
    const boss = await this.iniciar();
    await boss.send(COLA_DESCARGA_SIRE, { loteId }, { retryLimit: 0, expireInMinutes: 15 });
  }

  /** Solo el worker descifra las credenciales: la API le pide la prueba y espera su resultado. */
  async probarConexion(clienteId: string, usuarioId: string, esperaMs = 90_000): Promise<ResultadoPruebaSire> {
    const boss = await this.iniciar();
    const id = await boss.send(COLA_PRUEBA_SIRE, { clienteId, usuarioId }, { retryLimit: 0, expireInSeconds: 120 });
    if (!id) throw new ServiceUnavailableException({ mensaje: 'No se pudo iniciar la prueba. Vuelve a intentarlo.' });
    const limite = Date.now() + esperaMs;
    while (Date.now() < limite) {
      await new Promise((r) => setTimeout(r, 1000));
      const trabajo = await boss.getJobById(COLA_PRUEBA_SIRE, id);
      if (trabajo?.state === 'completed') return trabajo.output as ResultadoPruebaSire;
      if (trabajo && ['failed', 'cancelled'].includes(trabajo.state)) {
        throw new ServiceUnavailableException({ mensaje: 'La prueba falló dentro del sistema antes de llegar a SUNAT. Revisa los registros del servidor.' });
      }
    }
    await boss.cancel(COLA_PRUEBA_SIRE, id).catch(() => undefined);
    throw new ServiceUnavailableException({ mensaje: 'El proceso de fondo no respondió en 90 segundos. Si el servidor acaba de despertar, vuelve a intentarlo; si sigue igual, el worker está detenido.' });
  }

  async onModuleDestroy() {
    await this.boss?.stop({ graceful: false });
  }
}
