import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Contexto, DbService } from '../comun/db.service';
import { Ctx, RequierePermiso } from '../comun/peticion';
import { Valida } from '../comun/zod.pipe';

const filtro = z.object({
  clienteId: z.string().uuid().optional(),
  categoria: z.string().max(15).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});

/** El practicante ve solo sus acciones; Contador y Administrador, toda la bitácora (RLS). */
@Controller('bitacora')
export class BitacoraController {
  constructor(private readonly db: DbService) {}

  @Get()
  @RequierePermiso('bitacora.ver')
  listar(@Ctx() ctx: Contexto, @Query(new Valida(filtro)) f: z.infer<typeof filtro>) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT b.id, b.fecha_hora AS "fechaHora", b.categoria, b.evento, b.detalle, host(b.ip) AS ip,
                coalesce(u.nombre, 'Sistema') AS usuario, c.ruc, c.razon_social AS "razonSocial"
           FROM bitacora b
           LEFT JOIN usuario u ON u.id = b.usuario_id
           LEFT JOIN cliente c ON c.id = b.cliente_id
          WHERE ($1::uuid IS NULL OR b.cliente_id = $1) AND ($2::text IS NULL OR b.categoria = $2)
          ORDER BY b.id DESC LIMIT $3`,
        [f.clienteId ?? null, f.categoria ?? null, f.limite],
      );
      return rows;
    });
  }
}
