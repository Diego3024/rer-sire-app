import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { buscarTransicion, CredencialSire, EstadoPeriodo, nombrePeriodo, tienePermiso, TransicionPedida } from '@rer/compartido';
import { BitacoraService } from '../comun/bitacora.service';
import { CifradoService } from '../comun/cifrado.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';
import { SesionesService } from '../identidad/sesiones.service';
import { ColaService } from '../ingesta/cola.service';
import { calcularDelMes } from '../liquidacion/calculo';

/** Mes en curso en hora de Lima, como AAAAMM. */
export function mesActualLima(fecha = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit' }).formatToParts(fecha);
  const valor = (t: string) => partes.find((p) => p.type === t)!.value;
  return `${valor('year')}${valor('month')}`;
}

@Injectable()
export class PeriodosService {
  constructor(private readonly db: DbService, private readonly bitacora: BitacoraService) {}

  crear(ctx: Contexto, clienteId: string, anioMes: string) {
    if (anioMes > mesActualLima()) throw new BadRequestException({ mensaje: 'No se puede abrir un mes que todavía no empieza.' });
    return this.db.transaccion(ctx, async (db) => {
      const existe = await db.query('SELECT 1 FROM periodo WHERE cliente_id = $1 AND anio_mes = $2', [clienteId, anioMes]);
      if (existe.rowCount) throw new ConflictException({ mensaje: `${nombrePeriodo(anioMes)} ya está abierto para esta empresa.` });
      const { rows } = await db.query<{ id: string }>('SELECT crear_periodo($1, $2) AS id', [clienteId, anioMes]);
      return { id: rows[0].id };
    });
  }

  detalle(ctx: Contexto, clienteId: string, anioMes: string) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT p.id, p.anio_mes AS "anioMes", p.estado, to_char(p.fecha_vencimiento, 'YYYY-MM-DD') AS vencimiento,
                p.numero_orden_declaracion AS "numeroOrden", p.creado_por_sistema AS automatico, p.creado_en AS "creadoEn"
           FROM periodo p WHERE p.cliente_id = $1 AND p.anio_mes = $2`,
        [clienteId, anioMes],
      );
      if (!rows[0]) throw new NotFoundException({ mensaje: 'Ese mes no está abierto para esta empresa.' });
      const historial = await db.query(
        `SELECT h.estado_desde AS desde, h.estado_hacia AS hacia, h.motivo, h.fecha_hora AS "fechaHora",
                coalesce(u.nombre, 'Sistema') AS usuario
           FROM historial_estado h LEFT JOIN usuario u ON u.id = h.usuario_id
          WHERE h.periodo_id = $1 ORDER BY h.fecha_hora, h.id`,
        [rows[0].id],
      );
      return { ...rows[0], historial: historial.rows };
    });
  }

  // RF-16 / A05 §5.4: la API valida el permiso de la transición; la base valida que exista y escribe el historial.
  async cambiarEstado(ctx: Contexto, clienteId: string, anioMes: string, pedido: TransicionPedida, actor: UsuarioActual, origen: OrigenPeticion) {
    const actual = await this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query<{ id: string; estado: EstadoPeriodo }>(
        'SELECT id, estado FROM periodo WHERE cliente_id = $1 AND anio_mes = $2', [clienteId, anioMes],
      );
      return rows[0];
    });
    if (!actual) throw new NotFoundException({ mensaje: 'Ese mes no está abierto para esta empresa.' });
    const t = buscarTransicion(actual.estado, pedido.hacia);
    if (!t) throw new ConflictException({ mensaje: 'Ese cambio de estado no está permitido desde el estado actual.' });
    if (!tienePermiso(actor.roles, t.permiso)) {
      await this.bitacora.registrar({
        categoria: 'SEGURIDAD', evento: 'ACCION_DENEGADA', usuarioId: actor.id, clienteId, periodoId: actual.id,
        detalle: { ruta: 'POST /empresas/:clienteId/periodos/:anioMes/transiciones', permiso: t.permiso, cliente_pedido: clienteId, hacia: pedido.hacia },
        ip: origen.ip,
      });
      throw new ForbiddenException({ mensaje: 'No tienes permiso para esta acción.' });
    }
    if (t.exigeMotivo && !pedido.motivo?.trim()) {
      throw new BadRequestException({ mensaje: 'Escribe el motivo.', errores: [{ campo: 'motivo', mensaje: 'Obligatorio' }] });
    }
    return this.db.transaccion(ctx, async (db) => {
      // R19 / MJ-01: avisar antes de enviar a revisión un mes con compras sin decidir.
      if (pedido.hacia === 'EN_REVISION_HUMANA' && actual.estado !== 'VALIDADO' && actual.estado !== 'DECLARADO') {
        const { rows } = await db.query<{ n: number; criticas: number }>(
          `SELECT count(*)::int AS n,
                  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM alerta a JOIN regla r ON r.id = a.regla_id
                                                  WHERE a.comprobante_id = c.id AND r.severidad = 'CRITICA'))::int AS criticas
             FROM comprobante c WHERE c.periodo_id = $1 AND c.registro = 'COMPRA' AND c.estado_revision = 'POR_REVISAR'`, [actual.id],
        );
        const { n: pendientes, criticas } = rows[0];
        if (pendientes > 0 && !pedido.confirmarPendientes) {
          throw new ConflictException({
            codigo: 'COMPRAS_POR_REVISAR', pendientes, criticas,
            mensaje: `Quedan ${pendientes} ${pendientes === 1 ? 'compra' : 'compras'} «Por revisar»${criticas ? `, ${criticas} con alertas críticas` : ''}. Contabilízalas o exclúyelas antes de enviar, o escribe el motivo para enviar así.`,
          });
        }
        if (pendientes > 0 && !pedido.motivo?.trim()) {
          throw new BadRequestException({ mensaje: 'Escribe el motivo para enviar con compras por revisar.', errores: [{ campo: 'motivo', mensaje: 'Obligatorio' }] });
        }
        if (pendientes > 0) {
          await this.bitacora.registrar({
            categoria: 'ESTADO', evento: 'ENVIO_CON_PENDIENTES', usuarioId: actor.id, clienteId, periodoId: actual.id,
            detalle: { compras_por_revisar: pendientes, con_alertas_criticas: criticas, motivo: pedido.motivo?.trim() }, ip: origen.ip,
          }, db);
        }
      }
      // RC-01: no se valida un mes con diferencias mayores a S/ 1 frente a SUNAT.
      if (pedido.hacia === 'VALIDADO') {
        const calculo = await calcularDelMes(db, clienteId, actual.id, anioMes);
        if (calculo.criticas > 0) {
          throw new ConflictException({
            codigo: 'DISCREPANCIAS_SUNAT', discrepancias: calculo.criticas,
            mensaje: `La liquidación tiene ${calculo.criticas} ${calculo.criticas === 1 ? 'casilla' : 'casillas'} con más de S/ 1 de diferencia frente a SUNAT. Revísalas antes de validar.`,
          });
        }
      }
      await db.query('SELECT cambiar_estado_periodo($1, $2, $3, $4)', [actual.id, pedido.hacia, pedido.motivo ?? null, pedido.numeroOrden ?? null]);
      return { mensaje: `${nombrePeriodo(anioMes)}: ${t.accion.toLowerCase()} listo.` };
    });
  }
}

/** RS-02: solo Contador o Administrador, con segundo factor; nadie puede ver los valores. */
@Injectable()
export class CredencialesService {
  constructor(
    private readonly db: DbService,
    private readonly bitacora: BitacoraService,
    private readonly cifrado: CifradoService,
    private readonly sesiones: SesionesService,
    private readonly cola: ColaService,
  ) {}

  estado(ctx: Contexto, clienteId: string) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT cr.registrada_en AS "registradaEn", u.nombre AS "registradaPor", cr.ultimo_uso AS "ultimoUso",
                cr.resultado_ultimo_uso AS "resultadoUltimoUso"
           FROM credencial_sire cr JOIN usuario u ON u.id = cr.registrada_por WHERE cr.cliente_id = $1`,
        [clienteId],
      );
      return rows[0] ? { configurada: true, ...rows[0] } : { configurada: false };
    });
  }

  async registrar(ctx: Contexto, clienteId: string, datos: CredencialSire, actor: UsuarioActual, origen: OrigenPeticion) {
    await this.sesiones.exigirCodigo(actor.id, datos.codigo, origen);
    const sobre = this.cifrado.cifrarSobre({
      client_id: datos.clientId, client_secret: datos.clientSecret, usuario_sol: datos.usuarioSol, clave_sol: datos.claveSol,
    });
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query<{ estado: string }>('SELECT estado FROM cliente WHERE id = $1 FOR UPDATE', [clienteId]);
      if (!rows[0]) throw new NotFoundException({ mensaje: 'Empresa no encontrada.' });
      if (rows[0].estado !== 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa está dada de baja.' });
      const previa = await db.query('DELETE FROM credencial_sire WHERE cliente_id = $1', [clienteId]);
      await db.query(
        `INSERT INTO credencial_sire (cliente_id, valores_cifrados, clave_datos_cifrada, registrada_por) VALUES ($1, $2, $3, $4)`,
        [clienteId, sobre.valores, sobre.claveDatos, actor.id],
      );
      await this.bitacora.registrar(
        { categoria: 'SEGURIDAD', evento: previa.rowCount ? 'CREDENCIAL_REEMPLAZADA' : 'CREDENCIAL_REGISTRADA', usuarioId: actor.id, clienteId, detalle: { segundo_factor: true }, ip: origen.ip },
        db,
      );
      return { mensaje: 'Credenciales SIRE guardadas. Por seguridad no se vuelven a mostrar.' };
    });
  }

  async probar(ctx: Contexto, clienteId: string, actor: UsuarioActual) {
    await this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query<{ estado: string; credencial: boolean }>(
        `SELECT c.estado, EXISTS (SELECT 1 FROM credencial_sire cr WHERE cr.cliente_id = c.id) AS credencial FROM cliente c WHERE c.id = $1`,
        [clienteId],
      );
      if (!rows[0]) throw new NotFoundException({ mensaje: 'Empresa no encontrada.' });
      if (rows[0].estado !== 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa está dada de baja.' });
      if (!rows[0].credencial) throw new ConflictException({ mensaje: 'La empresa no tiene credenciales SIRE. Pide al contador que las registre.' });
    });
    return this.cola.probarConexion(clienteId, actor.id);
  }
}
