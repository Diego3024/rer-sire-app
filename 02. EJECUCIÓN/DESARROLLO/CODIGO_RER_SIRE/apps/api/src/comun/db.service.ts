import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow } from 'pg';
import { CONFIG, Config } from '../config';

/** Contexto de aislamiento que la API fija en cada transacción (A07 §7, A09 §5 paso 4). */
export interface Contexto {
  usuarioId: string | null;
  todos: boolean;
  clientes: string[];
}

export const CONTEXTO_SISTEMA: Contexto = { usuarioId: null, todos: true, clientes: [] };

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly pool: Pool;

  constructor(@Inject(CONFIG) config: Config) {
    this.pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
  }

  /** Consulta sin contexto: solo para tablas sin cliente_id (usuarios, sesiones). */
  async query<T extends QueryResultRow = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    const { rows } = await this.pool.query<T>(sql, params);
    return rows;
  }

  async transaccion<T>(ctx: Contexto, fn: (db: PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      await fijarContexto(db, ctx);
      const resultado = await fn(db);
      await db.query('COMMIT');
      return resultado;
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    } finally {
      db.release();
    }
  }

  /** Empresas donde el usuario es titular o apoyo vigente. */
  async clientesAsignados(usuarioId: string): Promise<string[]> {
    return this.transaccion({ usuarioId, todos: false, clientes: [] }, async (db) => {
      const { rows } = await db.query<{ cliente_id: string }>(
        'SELECT cliente_id FROM asignacion WHERE usuario_id = $1 AND vigente_hasta IS NULL',
        [usuarioId],
      );
      return rows.map((r) => r.cliente_id);
    });
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}

export async function fijarContexto(db: PoolClient, ctx: Contexto) {
  await db.query(
    `SELECT set_config('app.usuario_id', $1, true),
            set_config('app.alcance', $2, true),
            set_config('app.clientes_permitidos', $3, true)`,
    [ctx.usuarioId ?? '', ctx.todos ? 'TODOS' : '', ctx.todos ? '' : `{${ctx.clientes.join(',')}}`],
  );
}
