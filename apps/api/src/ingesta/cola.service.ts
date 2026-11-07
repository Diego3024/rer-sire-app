import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import PgBoss from 'pg-boss';
import { CONFIG, Config } from '../config';

export const COLA_DESCARGA_SIRE = 'descargar-sire';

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
      this.boss = boss;
      return boss;
    })();
    return this.iniciando;
  }

  async encolarDescarga(loteId: string): Promise<void> {
    const boss = await this.iniciar();
    await boss.send(COLA_DESCARGA_SIRE, { loteId }, { retryLimit: 0, expireInMinutes: 15 });
  }

  async onModuleDestroy() {
    await this.boss?.stop({ graceful: false });
  }
}
