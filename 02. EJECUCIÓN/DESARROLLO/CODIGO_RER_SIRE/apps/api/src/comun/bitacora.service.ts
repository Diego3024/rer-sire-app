import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DbService } from './db.service';

export type Categoria =
  | 'ACCESO' | 'INGESTA' | 'REGLA' | 'EDICION' | 'REVISION'
  | 'ELIMINACION' | 'ASIGNACION' | 'ESTADO' | 'SEGURIDAD' | 'EMPRESA' | 'LIQUIDACION' | 'EXPORTACION';

export interface Evento {
  categoria: Categoria;
  evento: string;
  usuarioId?: string | null;
  clienteId?: string | null;
  periodoId?: string | null;
  detalle?: Record<string, unknown>;
  ip?: string | null;
}

/** Bitácora de solo inserción (A07 §5.6). El detalle nunca lleva contraseñas, tokens ni credenciales. */
@Injectable()
export class BitacoraService {
  constructor(private readonly db: DbService) {}

  /** Con `tx`, el evento se confirma junto con la operación; sin `tx`, se guarda de inmediato. */
  async registrar(e: Evento, tx?: PoolClient): Promise<void> {
    const sql = `INSERT INTO bitacora (categoria, evento, usuario_id, cliente_id, periodo_id, detalle, ip)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`;
    const params = [
      e.categoria, e.evento, e.usuarioId ?? null, e.clienteId ?? null, e.periodoId ?? null,
      JSON.stringify(e.detalle ?? {}), e.ip ?? null,
    ];
    if (tx) await tx.query(sql, params);
    else await this.db.query(sql, params);
  }
}
