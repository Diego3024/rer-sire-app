import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CASILLAS_FV621, nombrePeriodo, tienePermiso, type GuardarLiquidacion, type Registro } from '@rer/compartido';
import type { PoolClient } from 'pg';
import { BitacoraService } from '../comun/bitacora.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';
import { libroXlsx, type Celda } from '../comun/xlsx';
import { calcularDelMes } from './calculo';

const EDITABLES = ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES', 'EN_REVISION_HUMANA'];
const NOMBRE_ESTADO_REVISION: Record<string, string> = { POR_REVISAR: 'Por revisar', CONTABILIZADA: 'Contabilizada', EXCLUIDA: 'Excluida' };
const NOMBRE_LISTA: Record<string, string> = { CONTABILIZADA: 'contabilizadas', EXCLUIDA: 'excluidas', POR_REVISAR: 'por revisar' };

interface Periodo { id: string; estado: string; ruc: string; razonSocial: string }

/** A15, A16 y A17: exportación de las listas a Excel (RF-25) y liquidación del FV 621 con su contraste con SUNAT (RF-13 y RF-14). */
@Injectable()
export class LiquidacionService {
  constructor(private readonly db: DbService, private readonly bitacora: BitacoraService) {}

  private async periodo(db: PoolClient, clienteId: string, anioMes: string): Promise<Periodo> {
    const { rows } = await db.query<Periodo>(
      `SELECT p.id, p.estado, c.ruc, c.razon_social AS "razonSocial"
         FROM periodo p JOIN cliente c ON c.id = p.cliente_id WHERE p.cliente_id = $1 AND p.anio_mes = $2`,
      [clienteId, anioMes],
    );
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Ese mes no está abierto para esta empresa.' });
    return rows[0];
  }

  obtener(ctx: Contexto, clienteId: string, anioMes: string) {
    return this.db.transaccion(ctx, async (db) => {
      const p = await this.periodo(db, clienteId, anioMes);
      const calculo = await calcularDelMes(db, clienteId, p.id, anioMes);
      const porCodigo = new Map(calculo.comparacion.map((x) => [x.codigo, x]));
      return {
        estado: p.estado,
        editable: EDITABLES.includes(p.estado),
        casillas: CASILLAS_FV621.map((c) => ({
          ...c,
          valor: calculo.resultado.casillas[c.codigo] ?? 0,
          sunat: porCodigo.get(c.codigo)?.sunat ?? null,
          diferencia: porCodigo.get(c.codigo)?.diferencia ?? null,
          critica: porCodigo.get(c.codigo)?.critica ?? false,
        })),
        saldoFavorSiguiente: calculo.resultado.saldoFavorSiguiente,
        totalAPagar: calculo.resultado.totalAPagar,
        prorrata: calculo.prorrata,
        manuales: calculo.guardado.manuales,
        arrastradoDe: calculo.arrastradoDe,
        comparadas: calculo.comparacion.length,
        criticas: calculo.criticas,
        alertas: calculo.alertas,
        conteo: calculo.conteo,
        actualizadoPor: calculo.guardado.actualizadoPor,
        actualizadoEn: calculo.guardado.actualizadoEn,
      };
    });
  }

  async guardar(ctx: Contexto, clienteId: string, anioMes: string, d: GuardarLiquidacion, actor: UsuarioActual, origen: OrigenPeticion) {
    await this.db.transaccion(ctx, async (db) => {
      const p = await this.periodo(db, clienteId, anioMes);
      if (!EDITABLES.includes(p.estado)) throw new ConflictException({ mensaje: `${nombrePeriodo(anioMes)} ya está validado o declarado: la liquidación no se puede cambiar.` });
      if (p.estado === 'EN_REVISION_HUMANA' && !tienePermiso(actor.roles, 'periodo.validar')) {
        throw new ForbiddenException({ mensaje: 'El mes está en revisión: solo el contador puede cambiar la liquidación.' });
      }
      const sunat = Object.fromEntries(Object.entries(d.sunat).filter(([codigo]) => CASILLAS_FV621.some((c) => c.codigo === codigo)));
      const m = d.manuales;
      await db.query(
        `INSERT INTO liquidacion (periodo_id, cliente_id, saldo_favor_anterior, percepciones_mes, percepciones_anteriores,
                                  retenciones_mes, retenciones_anteriores, pagos_previos, intereses, valores_sunat, actualizado_por, actualizado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
         ON CONFLICT (periodo_id) DO UPDATE SET
           saldo_favor_anterior = EXCLUDED.saldo_favor_anterior, percepciones_mes = EXCLUDED.percepciones_mes,
           percepciones_anteriores = EXCLUDED.percepciones_anteriores, retenciones_mes = EXCLUDED.retenciones_mes,
           retenciones_anteriores = EXCLUDED.retenciones_anteriores, pagos_previos = EXCLUDED.pagos_previos,
           intereses = EXCLUDED.intereses, valores_sunat = EXCLUDED.valores_sunat,
           actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
        [p.id, clienteId, m.saldoFavorAnterior, m.percepcionesMes, m.percepcionesAnteriores, m.retencionesMes, m.retencionesAnteriores,
          m.pagosPrevios, m.intereses, JSON.stringify(sunat), actor.id],
      );
      const calculo = await calcularDelMes(db, clienteId, p.id, anioMes);
      await this.bitacora.registrar({
        categoria: 'LIQUIDACION', evento: 'LIQUIDACION_GUARDADA', usuarioId: actor.id, clienteId, periodoId: p.id,
        detalle: { manuales: m, casillas_sunat: Object.keys(sunat).length, discrepancias_criticas: calculo.criticas },
        ip: origen.ip,
      }, db);
    });
    return this.obtener(ctx, clienteId, anioMes);
  }

  async exportar(ctx: Contexto, clienteId: string, anioMes: string, registro: Registro, estado: string | undefined, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const p = await this.periodo(db, clienteId, anioMes);
      const { rows } = await db.query(
        `SELECT c.*, to_char(c.fecha_emision, 'DD/MM/YYYY') AS fecha, t.nombre AS tipo_nombre,
                CASE WHEN r.id IS NOT NULL THEN r.serie || '-' || r.numero
                     WHEN c.doc_modificado IS NOT NULL THEN (c.doc_modificado ->> 'serie') || '-' || (c.doc_modificado ->> 'numero') END AS modifica
           FROM comprobante c
           LEFT JOIN tipo_comprobante t ON t.codigo = c.tipo_comprobante
           LEFT JOIN comprobante r ON r.id = c.comprobante_referencia_id
          WHERE c.cliente_id = $1 AND c.periodo_id = $2 AND c.registro = $3 AND ($4::text IS NULL OR c.estado_revision = $4)
          ORDER BY c.fecha_emision, c.serie, c.numero`,
        [clienteId, p.id, registro, estado ?? null],
      );
      const n = (v: unknown) => Number(v ?? 0);
      const esCompra = registro === 'COMPRA';
      const importes = esCompra
        ? [['Base DG', 'base_dg'], ['IGV DG', 'igv_dg'], ['Base DGNG', 'base_dgng'], ['IGV DGNG', 'igv_dgng'], ['Base DNG', 'base_dng'], ['IGV DNG', 'igv_dng'],
          ['No gravado', 'no_gravado'], ['ISC', 'isc'], ['ICBPER', 'icbper'], ['Otros tributos', 'otros_tributos'], ['Total', 'total']]
        : [['Exportación', 'valor_exportacion'], ['Base gravada', 'base_gravada'], ['IGV', 'igv'], ['Exonerado', 'exonerado'], ['Inafecto', 'inafecto'],
          ['ISC', 'isc'], ['ICBPER', 'icbper'], ['Otros tributos', 'otros_tributos'], ['Total', 'total']];
      const columnas = [
        { titulo: 'N°', ancho: 6 }, { titulo: 'Fecha de emisión', ancho: 12 }, { titulo: 'Tipo', ancho: 6 }, { titulo: 'Tipo de documento', ancho: 22 },
        { titulo: 'Serie', ancho: 8 }, { titulo: 'Número', ancho: 12 }, { titulo: esCompra ? 'RUC del proveedor' : 'Documento del cliente', ancho: 14 },
        { titulo: esCompra ? 'Proveedor' : 'Cliente', ancho: 36 }, { titulo: 'Moneda', ancho: 8 }, { titulo: 'Tipo de cambio', ancho: 9 },
        ...importes.map(([titulo]) => ({ titulo: `${titulo} (S/)`, ancho: 13, importe: true })),
        { titulo: 'Estado', ancho: 14 }, { titulo: 'Motivo de exclusión', ancho: 30 }, { titulo: 'Modifica a', ancho: 14 }, { titulo: 'CAR SUNAT', ancho: 30 },
      ];
      const filas: Celda[][] = rows.map((c, i) => [
        i + 1, c.fecha, c.tipo_comprobante, c.tipo_nombre, c.serie, c.numero, c.ruc_contraparte, c.razon_social_contraparte, c.moneda,
        c.moneda === 'PEN' ? null : n(c.tipo_cambio),
        ...importes.map(([, campo]) => n(c[campo])),
        NOMBRE_ESTADO_REVISION[c.estado_revision] ?? c.estado_revision, c.motivo_exclusion, c.modifica, c.car,
      ]);
      const suma = (campo: string) => Math.round(rows.reduce((s, c) => s + n(c[campo]), 0) * 100) / 100;
      const pie: Celda[] = ['Total', null, null, `${rows.length} ${rows.length === 1 ? 'comprobante' : 'comprobantes'}`, null, null, null, null, null, null,
        ...importes.map(([, campo]) => suma(campo)), null, null, null, null];

      const resumen = await db.query(
        `SELECT estado_revision AS estado, count(*)::int AS cantidad, sum(base_gravada)::float AS base, sum(igv)::float AS igv,
                sum(no_gravado)::float AS "noGravado", sum(total)::float AS total
           FROM comprobante WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3 GROUP BY estado_revision ORDER BY 1`,
        [clienteId, p.id, registro],
      );
      const nombreRegistro = esCompra ? 'Compras' : 'Ventas';
      const lista = estado ? NOMBRE_LISTA[estado] : 'todas';
      const titulo = `${nombreRegistro} ${lista} · ${p.razonSocial} (RUC ${p.ruc}) · ${nombrePeriodo(anioMes)}`;
      const libro = libroXlsx([
        { nombre: `${nombreRegistro} ${lista}`, titulo, columnas, filas, pie },
        {
          nombre: 'Resumen',
          titulo: `Resumen de ${nombreRegistro.toLowerCase()} · ${nombrePeriodo(anioMes)}`,
          columnas: [{ titulo: 'Estado', ancho: 16 }, { titulo: 'Comprobantes', ancho: 13 }, { titulo: 'Base gravada (S/)', ancho: 16, importe: true },
            { titulo: 'IGV (S/)', ancho: 14, importe: true }, { titulo: 'No gravado (S/)', ancho: 15, importe: true }, { titulo: 'Total (S/)', ancho: 15, importe: true }],
          filas: resumen.rows.map((r) => [NOMBRE_ESTADO_REVISION[r.estado] ?? r.estado, r.cantidad, r.base, r.igv, r.noGravado, r.total]),
        },
      ]);
      await this.bitacora.registrar({
        categoria: 'EXPORTACION', evento: 'LISTA_EXPORTADA', usuarioId: actor.id, clienteId, periodoId: p.id,
        detalle: { registro, estado: estado ?? 'TODOS', comprobantes: rows.length }, ip: origen.ip,
      }, db);
      const archivo = `${nombreRegistro}_${lista.replace(/ /g, '_')}_${p.ruc}_${anioMes}.xlsx`;
      return { libro, archivo };
    });
  }
}

