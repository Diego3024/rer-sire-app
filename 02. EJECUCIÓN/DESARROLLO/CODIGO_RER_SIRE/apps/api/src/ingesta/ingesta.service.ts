import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { COLUMNAS_RESUMIDAS, columnasTotalizables, ErrorArchivoSire, leerArchivoSire, NOMBRE_REGISTRO, nombrePeriodo, type LecturaSire, type Registro } from '@rer/compartido';
import { createHash } from 'node:crypto';
import { PoolClient } from 'pg';
import { BitacoraService } from '../comun/bitacora.service';
import { CifradoService } from '../comun/cifrado.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';
import { textoDelArchivo } from './archivo-sire';
import { ColaService } from './cola.service';
import { aplicarReglas } from '../revision/motor-reglas';

export const MOTIVO_EXCLUIDO_SIRE = 'Excluido en SIRE';
const ESTADOS_EDITABLES = ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'];

interface Periodo {
  id: string;
  estado: string;
  ruc: string;
  cliente_estado: string;
}

export interface Resumen {
  loteId: string;
  registro: Registro;
  origen: 'API' | 'ARCHIVO';
  estado: string;
  nombreArchivo: string | null;
  filasLeidas: number | null;
  filasRechazadas: number | null;
  nuevos: number | null;
  seMantienen: number | null;
  excluidosSire: number | null;
  errores: Array<{ fila: number; mensaje: string }>;
  /** Filas que no son comprobantes (totales agregados en Excel): no se cargan ni son error. */
  avisos: Array<{ fila: number; mensaje: string }>;
  mensaje: string | null;
  archivoRepetido: { fechaHora: string; usuario: string } | null;
  totales: { base: number; igv: number; total: number } | null;
  /** Antes de aplicar: los comprobantes ya cargados que el archivo no trae y los que no se actualizan por error. */
  cambios: { cargados: number; salen: ComprobanteAfectado[]; conError: ComprobanteAfectado[] } | null;
}

export interface ComprobanteAfectado {
  car: string;
  ruc: string | null;
  razonSocial: string | null;
  documento: string;
  total: number;
  fila?: number;
}

type FilaError = { fila: number; mensaje: string; car?: string; aviso?: boolean };
const carsConError = (errores: FilaError[] | null) => (errores ?? []).filter((e) => !e.aviso && e.car).map((e) => e.car as string);

const centimosASoles = (c: number) => Math.round(c) / 100;

/**
 * Pipeline único de ingesta (ADR-04): el archivo subido y la descarga por API terminan en el mismo
 * lector, la misma validación y el mismo resumen previo por CAR antes de tocar los comprobantes.
 */
@Injectable()
export class IngestaService {
  constructor(
    private readonly db: DbService,
    private readonly bitacora: BitacoraService,
    private readonly cifrado: CifradoService,
    private readonly cola: ColaService,
  ) {}

  // A11: importación por archivo (.txt, .csv o .zip de SIRE).
  async importarArchivo(ctx: Contexto, clienteId: string, anioMes: string, registro: Registro, nombre: string, contenido: Buffer, actor: UsuarioActual, origen: OrigenPeticion) {
    const texto = textoDelArchivo(nombre, contenido);
    return this.db.transaccion(ctx, async (db) => {
      const periodo = await this.periodoEditable(db, clienteId, anioMes);
      const { lectura, hash } = await this.leer(db, periodo, clienteId, anioMes, registro, texto, contenido, actor, origen, nombre);
      await db.query(
        `UPDATE lote_ingesta SET estado = 'DESCARTADO', filas = NULL
          WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3 AND estado = 'PREVIA'`,
        [clienteId, periodo.id, registro],
      );
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO lote_ingesta (cliente_id, periodo_id, registro, origen, estado, nombre_archivo, usuario_id)
         VALUES ($1, $2, $3, 'ARCHIVO', 'PREVIA', $4, $5) RETURNING id`,
        [clienteId, periodo.id, registro, nombre.slice(0, 255), actor.id],
      );
      await db.query(
        'INSERT INTO lote_archivo (lote_id, cliente_id, contenido_cifrado, bytes) VALUES ($1, $2, $3, $4)',
        [rows[0].id, clienteId, this.cifrado.cifrarBytes(contenido), contenido.length],
      );
      await this.guardarPrevia(db, rows[0].id, clienteId, periodo.id, lectura, hash);
      return this.resumen(db, clienteId, rows[0].id);
    });
  }

  // A12: la descarga por API la hace el worker; aquí solo se crea el lote y se encola.
  async solicitarDescarga(ctx: Contexto, clienteId: string, anioMes: string, registro: Registro, actor: UsuarioActual, origen: OrigenPeticion, soloComparar = false) {
    const loteId = await this.db.transaccion(ctx, async (db) => {
      const periodo = soloComparar ? await this.periodoExistente(db, clienteId, anioMes) : await this.periodoEditable(db, clienteId, anioMes);
      const credencial = await db.query('SELECT 1 FROM credencial_sire WHERE cliente_id = $1', [clienteId]);
      if (!credencial.rowCount) {
        throw new ConflictException({ mensaje: 'La empresa no tiene credenciales SIRE. Pide al contador que las registre, o importa el archivo .txt del registro.' });
      }
      await db.query(
        `UPDATE lote_ingesta SET estado = 'DESCARTADO', filas = NULL
          WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3 AND estado = 'PREVIA'`,
        [clienteId, periodo.id, registro],
      );
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO lote_ingesta (cliente_id, periodo_id, registro, origen, estado, mensaje, usuario_id)
         VALUES ($1, $2, $3, 'API', 'EN_PROCESO', 'Pidiendo el archivo a SUNAT', $4)
         ON CONFLICT DO NOTHING RETURNING id`,
        [clienteId, periodo.id, registro, actor.id],
      );
      if (!rows[0]) throw new ConflictException({ mensaje: `Ya hay una descarga de ${NOMBRE_REGISTRO[registro].toLowerCase()} en curso para este mes.` });
      await this.bitacora.registrar(
        { categoria: 'INGESTA', evento: 'DESCARGA_SIRE_SOLICITADA', usuarioId: actor.id, clienteId, periodoId: periodo.id, detalle: { lote: rows[0].id, registro, anio_mes: anioMes }, ip: origen.ip },
        db,
      );
      return rows[0].id;
    });
    try {
      await this.cola.encolarDescarga(loteId);
    } catch (e) {
      await this.db.transaccion(ctx, (db) =>
        db.query(`UPDATE lote_ingesta SET estado = 'FALLIDO', mensaje = $2 WHERE id = $1`,
          [loteId, 'La descarga no llegó a enviarse a SUNAT por una falla del sistema. Vuelve a intentarlo.']));
      throw e;
    }
    return { loteId };
  }

  /** Estado del lote. Si el worker ya trajo el archivo, se lee aquí con el mismo pipeline que un archivo subido. */
  async lote(ctx: Contexto, clienteId: string, anioMes: string, loteId: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const lote = await this.loteDelMes(db, clienteId, anioMes, loteId);
      if (lote.estado === 'DESCARGADO') {
        const { rows } = await db.query<{ contenido_cifrado: Buffer }>('SELECT contenido_cifrado FROM lote_archivo WHERE lote_id = $1', [loteId]);
        const contenido = this.cifrado.descifrarBytes(rows[0].contenido_cifrado);
        try {
          const periodo = await this.periodoEditable(db, clienteId, anioMes);
          const texto = textoDelArchivo(lote.nombre_archivo ?? 'sire.zip', contenido);
          const { lectura, hash } = await this.leer(db, periodo, clienteId, anioMes, lote.registro, texto, contenido, actor, origen, lote.nombre_archivo);
          await this.guardarPrevia(db, loteId, clienteId, periodo.id, lectura, hash);
        } catch (e) {
          const mensaje = (e as { response?: { mensaje?: string } }).response?.mensaje ?? (e as Error).message;
          await db.query(`UPDATE lote_ingesta SET estado = 'FALLIDO', mensaje = $2 WHERE id = $1`, [loteId, mensaje]);
        }
      }
      return this.resumen(db, clienteId, loteId);
    });
  }

  // F06: aplicar la sincronización por CAR después de ver el resumen.
  async aplicar(ctx: Contexto, clienteId: string, anioMes: string, loteId: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const lote = await this.loteDelMes(db, clienteId, anioMes, loteId, true);
      if (lote.estado !== 'PREVIA') throw new ConflictException({ mensaje: 'Esta carga ya no se puede aplicar. Vuelve a importar el archivo.' });
      const periodo = await this.periodoEditable(db, clienteId, anioMes);
      const filas = lote.filas ?? [];
      const inicial = lote.registro === 'COMPRA' ? 'POR_REVISAR' : 'CONTABILIZADA';
      const cars = filas.map((f: { car: string }) => f.car);
      const protegidos = [...cars, ...carsConError(lote.errores)];

      const insertados = await db.query(
        `INSERT INTO comprobante (cliente_id, periodo_id, lote_id, registro, car, fila_origen, tipo_comprobante, serie, numero,
                                  fecha_emision, fecha_vencimiento, tipo_doc_contraparte, ruc_contraparte, razon_social_contraparte,
                                  moneda, tipo_cambio, base_gravada, igv, no_gravado, otros_tributos, total, importe_original,
                                  es_importacion, doc_modificado, estado_sunat, estado_revision, datos_origen,
                                  valor_exportacion, exonerado, inafecto, base_dg, igv_dg, base_dgng, igv_dgng, base_dng, igv_dng,
                                  isc, icbper, tasa_igv, ruc_contraparte_valido)
         SELECT $1, $2, $3, $4, x.car, x.fila, x."tipoComprobante", x.serie, x.numero,
                x."fechaEmision"::date, x."fechaVencimiento"::date, x."tipoDocContraparte", x."nroDocContraparte", left(x."razonSocialContraparte", 200),
                x.moneda, x."tipoCambio", x."baseGravada" / 100.0, x.igv / 100.0, x."noGravado" / 100.0, x."otrosTributos" / 100.0,
                x.total / 100.0, x."importeOriginal" / 100.0, x."esImportacion", x."docModificado", x."estadoSunat", $5, x.origen,
                x."valorExportacion" / 100.0, x.exonerado / 100.0, x.inafecto / 100.0, x."baseDg" / 100.0, x."igvDg" / 100.0,
                x."baseDgng" / 100.0, x."igvDgng" / 100.0, x."baseDng" / 100.0, x."igvDng" / 100.0, x.isc / 100.0, x.icbper / 100.0,
                x."tasaIgv", x."rucContraparteValido"
           FROM jsonb_to_recordset($6::jsonb) AS x(car text, fila int, "tipoComprobante" text, serie text, numero text,
                "fechaEmision" text, "fechaVencimiento" text, "tipoDocContraparte" text, "nroDocContraparte" text,
                "razonSocialContraparte" text, moneda text, "tipoCambio" numeric, "baseGravada" bigint, igv bigint,
                "noGravado" bigint, "otrosTributos" bigint, total bigint, "importeOriginal" bigint, "esImportacion" boolean,
                "docModificado" jsonb, "estadoSunat" text, origen jsonb, "valorExportacion" bigint, exonerado bigint,
                inafecto bigint, "baseDg" bigint, "igvDg" bigint, "baseDgng" bigint, "igvDgng" bigint, "baseDng" bigint,
                "igvDng" bigint, isc bigint, icbper bigint, "tasaIgv" numeric, "rucContraparteValido" boolean)
         ON CONFLICT (cliente_id, periodo_id, registro, car) DO NOTHING`,
        [clienteId, periodo.id, loteId, lote.registro, inicial, JSON.stringify(filas)],
      );
      // Las notas de crédito y débito se enlazan con el comprobante que modifican, si está cargado (A13).
      await db.query(
        `UPDATE comprobante n SET comprobante_referencia_id = o.id
           FROM comprobante o
          WHERE n.cliente_id = $1 AND n.periodo_id = $2 AND n.registro = $3 AND n.doc_modificado IS NOT NULL
            AND n.comprobante_referencia_id IS NULL AND o.cliente_id = n.cliente_id AND o.registro = n.registro
            AND o.tipo_comprobante = n.doc_modificado->>'tipo' AND o.serie = upper(n.doc_modificado->>'serie')
            AND ltrim(o.numero, '0') = ltrim(n.doc_modificado->>'numero', '0') AND o.id <> n.id`,
        [clienteId, periodo.id, lote.registro],
      );
      // Un CAR que había salido de SIRE y vuelve a aparecer regresa a su estado inicial.
      await db.query(
        `UPDATE comprobante SET estado_revision = $5, motivo_exclusion = NULL, decidido_por = NULL, decidido_en = now()
          WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3 AND car = ANY($4::text[]) AND motivo_exclusion = $6`,
        [clienteId, periodo.id, lote.registro, cars, inicial, MOTIVO_EXCLUIDO_SIRE],
      );
      const excluidos = await db.query(
        `UPDATE comprobante SET estado_revision = 'EXCLUIDA', motivo_exclusion = $5, decidido_por = NULL, decidido_en = now()
          WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3 AND NOT (car = ANY($4::text[]))
            AND estado_revision <> 'EXCLUIDA'`,
        [clienteId, periodo.id, lote.registro, protegidos, MOTIVO_EXCLUIDO_SIRE],
      );
      const nuevos = insertados.rowCount ?? 0;
      // A14: las reglas vigentes revisan el mes completo y dejan alertas; no cambian ningún estado.
      const reglas = await aplicarReglas(db, clienteId, periodo.id);
      await db.query(
        `UPDATE lote_ingesta SET estado = 'COMPLETADO', aplicado_en = now(), filas = NULL,
                nuevos = $2, se_mantienen = $3, excluidos_sire = $4 WHERE id = $1`,
        [loteId, nuevos, cars.length - nuevos, excluidos.rowCount ?? 0],
      );
      await this.bitacora.registrar(
        {
          categoria: 'INGESTA', evento: 'LOTE_CARGADO', usuarioId: actor.id, clienteId, periodoId: periodo.id,
          detalle: {
            lote: loteId, registro: lote.registro, origen: lote.origen, archivo: lote.nombre_archivo, hash: lote.hash_sha256,
            filas_leidas: lote.filas_leidas, filas_rechazadas: lote.filas_rechazadas,
            nuevos, se_mantienen: cars.length - nuevos, excluidos_sire: excluidos.rowCount ?? 0,
            reglas: reglas.reglas, alertas: reglas.alertas,
          },
          ip: origen.ip,
        },
        db,
      );
      return this.resumen(db, clienteId, loteId);
    });
  }

  async descartar(ctx: Contexto, clienteId: string, anioMes: string, loteId: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const lote = await this.loteDelMes(db, clienteId, anioMes, loteId, true);
      if (!['PREVIA', 'DESCARGADO', 'FALLIDO'].includes(lote.estado)) throw new ConflictException({ mensaje: 'Esta carga ya no se puede cancelar.' });
      await db.query(`UPDATE lote_ingesta SET estado = 'DESCARTADO', filas = NULL WHERE id = $1`, [loteId]);
      await this.bitacora.registrar(
        { categoria: 'INGESTA', evento: 'LOTE_DESCARTADO', usuarioId: actor.id, clienteId, periodoId: lote.periodo_id, detalle: { lote: loteId, registro: lote.registro }, ip: origen.ip },
        db,
      );
      return { mensaje: 'Carga cancelada. No cambió ningún comprobante.' };
    });
  }

  lotes(ctx: Contexto, clienteId: string, anioMes: string) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT l.id, l.registro, l.origen, l.estado, l.nombre_archivo AS "nombreArchivo", l.filas_leidas AS "filasLeidas",
                l.filas_rechazadas AS "filasRechazadas", l.nuevos, l.se_mantienen AS "seMantienen", l.excluidos_sire AS "excluidosSire",
                l.mensaje, l.fecha_hora AS "fechaHora", l.aplicado_en AS "aplicadoEn", u.nombre AS usuario
           FROM lote_ingesta l JOIN periodo p ON p.id = l.periodo_id JOIN usuario u ON u.id = l.usuario_id
          WHERE l.cliente_id = $1 AND p.anio_mes = $2
          ORDER BY l.fecha_hora DESC LIMIT 50`,
        [clienteId, anioMes],
      );
      return rows;
    });
  }

  /**
   * Lista con la vista resumida (la de SISCONT): las columnas de SIRE tal como vienen y una fila de totales
   * en soles de todo el filtro, no solo de la página. «Todos» no suma los excluidos.
   */
  comprobantes(ctx: Contexto, clienteId: string, anioMes: string, f: { registro: Registro; estado?: string; alerta?: string; buscar?: string; orden?: 'fecha' | 'total_desc' | 'total_asc' | 'tercero'; pagina: number; porPagina: number }) {
    return this.db.transaccion(ctx, async (db) => {
      const base = `c.cliente_id = $1 AND p.anio_mes = $2 AND c.registro = $3`;
      const sinAcentos = (expr: string) => `translate(lower(${expr}), 'áéíóúäëïöüàèìòùâêîôû', 'aeiouaeiouaeiouaeiou')`;
      // $4 estado, $5 alerta (TODAS, una severidad o el código de una regla), $6 texto a buscar.
      const filtros = `${base}
            AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM alerta a JOIN regla r ON r.id = a.regla_id
                  WHERE a.comprobante_id = c.id AND ($5 = 'TODAS' AND r.severidad <> 'INFO' OR r.codigo = $5 OR r.severidad = $5)))
            AND ($6::text IS NULL OR ${sinAcentos("c.serie || '-' || c.numero")} LIKE '%' || ${sinAcentos('$6')} || '%'
                 OR coalesce(c.ruc_contraparte, '') ILIKE '%' || $6 || '%'
                 OR ${sinAcentos("coalesce(c.razon_social_contraparte, '')")} LIKE '%' || ${sinAcentos('$6')} || '%')`;
      const params = [clienteId, anioMes, f.registro, f.estado ?? null, f.alerta ?? null, f.buscar?.replace(/\s+/g, ' ').trim() || null];
      const ordenSql = f.orden === 'total_desc'
        ? 'c.total DESC, c.fecha_emision DESC, c.serie, c.numero'
        : f.orden === 'total_asc'
          ? 'c.total ASC, c.fecha_emision ASC, c.serie, c.numero'
          : f.orden === 'tercero'
            ? "coalesce(c.razon_social_contraparte, '') ASC, c.fecha_emision, c.serie, c.numero"
            : 'c.fecha_emision, c.serie, c.numero';
      const resumen = await db.query(
        `SELECT c.estado_revision AS estado, count(*)::int AS cantidad, sum(c.base_gravada)::float AS base,
                sum(c.igv)::float AS igv, sum(c.no_gravado)::float AS "noGravado", sum(c.total)::float AS total
           FROM comprobante c JOIN periodo p ON p.id = c.periodo_id WHERE ${base} GROUP BY c.estado_revision`,
        [clienteId, anioMes, f.registro],
      );
      const alertas = await db.query(
        `SELECT r.codigo, r.nombre, r.severidad, count(DISTINCT a.comprobante_id)::int AS cantidad
           FROM alerta a JOIN regla r ON r.id = a.regla_id JOIN comprobante c ON c.id = a.comprobante_id JOIN periodo p ON p.id = c.periodo_id
          WHERE ${base} GROUP BY r.codigo, r.nombre, r.severidad
          ORDER BY CASE r.severidad WHEN 'CRITICA' THEN 0 WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END, r.nombre`,
        [clienteId, anioMes, f.registro],
      );
      const { rows } = await db.query(
        `SELECT c.id, c.tipo_comprobante AS tipo, t.nombre AS "tipoNombre", c.serie, c.numero,
                c.tipo_doc_contraparte AS "tipoDoc", c.ruc_contraparte AS "nroDoc", c.razon_social_contraparte AS "razonSocial",
                c.estado_revision AS estado, c.motivo_exclusion AS "motivoExclusion", c.tasa_igv::float AS "tasaIgv",
                c.ruc_contraparte_valido AS "rucValido", l.origen, c.datos_origen AS "datosOrigen",
                CASE WHEN c.doc_modificado IS NULL THEN NULL ELSE json_build_object(
                  'documento', coalesce((SELECT r.serie || '-' || r.numero FROM comprobante r WHERE r.id = c.comprobante_referencia_id),
                                        (c.doc_modificado ->> 'serie') || '-' || (c.doc_modificado ->> 'numero')),
                  'enSistema', c.comprobante_referencia_id IS NOT NULL) END AS modifica,
                coalesce((SELECT json_agg(json_build_object('codigo', r.codigo, 'nombre', r.nombre, 'version', r.version,
                                                            'severidad', r.severidad, 'mensaje', a.mensaje)
                                  ORDER BY CASE r.severidad WHEN 'CRITICA' THEN 0 WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END)
                            FROM alerta a JOIN regla r ON r.id = a.regla_id WHERE a.comprobante_id = c.id), '[]') AS alertas,
                count(*) OVER ()::int AS "totalFilas"
           FROM comprobante c JOIN periodo p ON p.id = c.periodo_id
           JOIN lote_ingesta l ON l.id = c.lote_id
           LEFT JOIN tipo_comprobante t ON t.codigo = c.tipo_comprobante
          WHERE ${filtros} AND ($4::text IS NULL OR c.estado_revision = $4)
          ORDER BY ${ordenSql}
          LIMIT $7 OFFSET $8`,
        [...params, f.porPagina, (f.pagina - 1) * f.porPagina],
      );

      // Cada importe se pasa a soles con el tipo de cambio de SIRE; las notas de crédito informadas en positivo restan.
      const importe = (n: number) => `coalesce(nullif(replace(c.datos_origen ->> $${n}, ',', ''), '')::numeric, 0)`;
      const sumables = columnasTotalizables(f.registro);
      const claves = [...sumables.map((c) => c.clave), 'Total CP'];
      const desde = params.length + 1;
      const signo = `CASE WHEN c.total < 0 AND ${importe(desde + claves.length - 1)} > 0 THEN -1 ELSE 1 END`;
      const totales = await db.query(
        `SELECT count(*)::int AS cantidad,
                ${sumables.map((_, i) => `coalesce(sum(${signo} * round(${importe(desde + i)} * CASE WHEN c.moneda = 'PEN' THEN 1 ELSE c.tipo_cambio END, 2)), 0)::float AS c${i}`).join(',\n                ')}
           FROM comprobante c JOIN periodo p ON p.id = c.periodo_id
          WHERE ${filtros} AND (CASE WHEN $4::text IS NULL THEN c.estado_revision <> 'EXCLUIDA' ELSE c.estado_revision = $4 END)`,
        [...params, ...claves],
      );
      const fila = totales.rows[0];
      // Para «seleccionar todos los del filtro» en las acciones masivas, aunque estén en otras páginas.
      const todos = await db.query<{ id: string }>(
        `SELECT c.id FROM comprobante c JOIN periodo p ON p.id = c.periodo_id
          WHERE ${filtros} AND ($4::text IS NULL OR c.estado_revision = $4)
          ORDER BY c.fecha_emision, c.serie, c.numero LIMIT 2000`,
        params,
      );

      const columnas = COLUMNAS_RESUMIDAS[f.registro];
      return {
        resumen: resumen.rows,
        alertas: alertas.rows,
        ids: todos.rows.map((r) => r.id),
        columnas,
        totalFilas: rows[0]?.totalFilas ?? 0,
        filas: rows.map(({ totalFilas: _t, datosOrigen, ...r }) => ({
          ...r,
          sire: Object.fromEntries(columnas.map((c) => [c.clave, (datosOrigen as Record<string, string>)[c.clave] ?? ''])),
        })),
        totales: {
          cantidad: fila.cantidad,
          importes: Object.fromEntries(sumables.map((c, i) => [c.clave, fila[`c${i}`]])),
        },
      };
    });
  }

  /** Ficha del comprobante con su desglose y la fila original de SIRE (trazabilidad del origen, RF-15). */
  comprobante(ctx: Contexto, clienteId: string, anioMes: string, comprobanteId: string) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT c.id, c.registro, c.car, c.tipo_comprobante AS tipo, t.nombre AS "tipoNombre", c.serie, c.numero,
                to_char(c.fecha_emision, 'YYYY-MM-DD') AS "fechaEmision", to_char(c.fecha_vencimiento, 'YYYY-MM-DD') AS "fechaVencimiento",
                c.tipo_doc_contraparte AS "tipoDoc", c.ruc_contraparte AS "nroDoc", c.razon_social_contraparte AS "razonSocial",
                c.ruc_contraparte_valido AS "rucValido", c.moneda, c.tipo_cambio::float AS "tipoCambio",
                c.importe_original::float AS "importeOriginal", c.es_importacion AS "esImportacion", c.tasa_igv::float AS "tasaIgv",
                json_build_object(
                  'baseGravada', c.base_gravada::float, 'igv', c.igv::float, 'noGravado', c.no_gravado::float,
                  'valorExportacion', c.valor_exportacion::float, 'exonerado', c.exonerado::float, 'inafecto', c.inafecto::float,
                  'baseDg', c.base_dg::float, 'igvDg', c.igv_dg::float, 'baseDgng', c.base_dgng::float, 'igvDgng', c.igv_dgng::float,
                  'baseDng', c.base_dng::float, 'igvDng', c.igv_dng::float, 'isc', c.isc::float, 'icbper', c.icbper::float,
                  'otrosTributos', c.otros_tributos::float, 'total', c.total::float) AS importes,
                c.doc_modificado AS "docModificado",
                CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object('id', r.id, 'serie', r.serie, 'numero', r.numero, 'total', r.total::float) END AS referencia,
                c.estado_revision AS estado, c.motivo_exclusion AS "motivoExclusion", c.estado_sunat AS "estadoSunat",
                c.fila_origen AS "filaOrigen", c.datos_origen AS "datosOrigen",
                c.decidido_en AS "decididoEn", du.nombre AS "decididoPor",
                coalesce((SELECT json_agg(json_build_object('codigo', g.codigo, 'nombre', g.nombre, 'version', g.version,
                                                            'severidad', g.severidad, 'descripcion', g.descripcion, 'mensaje', a.mensaje)
                                  ORDER BY CASE g.severidad WHEN 'CRITICA' THEN 0 WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END)
                            FROM alerta a JOIN regla g ON g.id = a.regla_id WHERE a.comprobante_id = c.id), '[]') AS alertas,
                json_build_object('origen', l.origen, 'archivo', l.nombre_archivo, 'fechaHora', l.aplicado_en, 'usuario', u.nombre, 'layout', l.version_layout) AS lote
           FROM comprobante c
           JOIN periodo p ON p.id = c.periodo_id
           JOIN lote_ingesta l ON l.id = c.lote_id
           JOIN usuario u ON u.id = l.usuario_id
           LEFT JOIN tipo_comprobante t ON t.codigo = c.tipo_comprobante
           LEFT JOIN comprobante r ON r.id = c.comprobante_referencia_id
           LEFT JOIN usuario du ON du.id = c.decidido_por
          WHERE c.id = $1 AND c.cliente_id = $2 AND p.anio_mes = $3`,
        [comprobanteId, clienteId, anioMes],
      );
      if (!rows[0]) throw new NotFoundException({ mensaje: 'Comprobante no encontrado.' });
      return rows[0];
    });
  }

  private async leer(
    db: PoolClient, periodo: Periodo, clienteId: string, anioMes: string, registro: Registro, texto: string, contenido: Buffer,
    actor: UsuarioActual, origen: OrigenPeticion, nombre: string | null,
  ): Promise<{ lectura: LecturaSire; hash: string }> {
    const rechazar = async (mensaje: string) => {
      await this.bitacora.registrar({
        categoria: 'INGESTA', evento: 'LOTE_RECHAZADO', usuarioId: actor.id, clienteId, periodoId: periodo.id,
        detalle: { registro, archivo: nombre, motivo: mensaje }, ip: origen.ip,
      });
      return new BadRequestException({ mensaje });
    };
    let lectura: LecturaSire;
    try {
      lectura = leerArchivoSire(texto);
    } catch (e) {
      if (e instanceof ErrorArchivoSire) throw await rechazar(e.message);
      throw e;
    }
    if (lectura.registro !== registro) {
      throw await rechazar(`El archivo es de ${NOMBRE_REGISTRO[lectura.registro].toLowerCase()}, pero elegiste ${NOMBRE_REGISTRO[registro].toLowerCase()}.`);
    }
    if ((lectura.ruc && lectura.ruc !== periodo.ruc) || (lectura.periodo && lectura.periodo !== anioMes)) {
      throw await rechazar(`El archivo es de otro periodo o de otra empresa (trae RUC ${lectura.ruc ?? '—'} y periodo ${lectura.periodo ?? '—'}; esperaba ${periodo.ruc} y ${anioMes}). No se cargó nada.`);
    }
    if (lectura.comprobantes.length === 0) {
      throw await rechazar(lectura.filasLeidas === 0 ? 'El archivo no tiene comprobantes.' : 'Ninguna fila del archivo es válida. Revisa el reporte de errores.');
    }
    return { lectura, hash: createHash('sha256').update(contenido).digest('hex') };
  }

  private async guardarPrevia(db: PoolClient, loteId: string, clienteId: string, periodoId: string, lectura: LecturaSire, hash: string) {
    const { rows } = await db.query<{ car: string; estado_revision: string }>(
      `SELECT car, estado_revision FROM comprobante c JOIN lote_ingesta l ON l.id = $1
        WHERE c.cliente_id = $2 AND c.periodo_id = $3 AND c.registro = l.registro`,
      [loteId, clienteId, periodoId],
    );
    const existentes = new Set(rows.map((r) => r.car));
    const enArchivo = new Set([...lectura.comprobantes.map((c) => c.car), ...carsConError(lectura.errores)]);
    const seMantienen = lectura.comprobantes.filter((c) => existentes.has(c.car)).length;
    const excluidos = rows.filter((r) => !enArchivo.has(r.car) && r.estado_revision !== 'EXCLUIDA').length;
    const errores: FilaError[] = [...lectura.errores, ...lectura.avisos.map((a) => ({ ...a, aviso: true }))];
    await db.query(
      `UPDATE lote_ingesta SET estado = 'PREVIA', version_layout = $2, hash_sha256 = $3, filas_leidas = $4, filas_rechazadas = $5,
              nuevos = $6, se_mantienen = $7, excluidos_sire = $8, errores = $9, filas = $10, mensaje = NULL
        WHERE id = $1`,
      [
        loteId, lectura.versionLayout, hash, lectura.filasLeidas, lectura.errores.length,
        lectura.comprobantes.length - seMantienen, seMantienen, excluidos,
        JSON.stringify(errores), JSON.stringify(lectura.comprobantes),
      ],
    );
  }

  private async resumen(db: PoolClient, clienteId: string, loteId: string): Promise<Resumen> {
    const { rows } = await db.query(
      `SELECT l.*, (SELECT json_build_object('fechaHora', o.aplicado_en, 'usuario', u.nombre)
                      FROM lote_ingesta o JOIN usuario u ON u.id = o.usuario_id
                     WHERE o.cliente_id = l.cliente_id AND o.periodo_id = l.periodo_id AND o.hash_sha256 = l.hash_sha256
                       AND o.estado = 'COMPLETADO' AND o.id <> l.id ORDER BY o.aplicado_en DESC LIMIT 1) AS repetido
         FROM lote_ingesta l WHERE l.id = $1 AND l.cliente_id = $2`,
      [loteId, clienteId],
    );
    const l = rows[0];
    let totales: Resumen['totales'] = null;
    let cambios: Resumen['cambios'] = null;
    const errores: FilaError[] = l.errores ?? [];
    if (Array.isArray(l.filas)) {
      const suma = (k: string) => centimosASoles(l.filas.reduce((s: number, f: Record<string, number>) => s + f[k], 0));
      totales = { base: suma('baseGravada'), igv: suma('igv'), total: suma('total') };
      const enArchivo = l.filas.map((f: { car: string }) => f.car);
      const conError = carsConError(errores);
      const { rows: cargados } = await db.query<ComprobanteAfectado & { estado: string }>(
        `SELECT car, ruc_contraparte AS ruc, razon_social_contraparte AS "razonSocial",
                serie || '-' || numero AS documento, total::float AS total, estado_revision AS estado
           FROM comprobante WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3
          ORDER BY fecha_emision, serie, numero`,
        [clienteId, l.periodo_id, l.registro],
      );
      const vigentes = cargados.filter((c) => c.estado !== 'EXCLUIDA');
      const sinEstado = ({ estado: _e, ...c }: ComprobanteAfectado & { estado: string }) => c;
      cambios = {
        cargados: vigentes.length,
        salen: vigentes.filter((c) => !enArchivo.includes(c.car) && !conError.includes(c.car)).map(sinEstado),
        conError: cargados.filter((c) => conError.includes(c.car))
          .map((c) => ({ ...sinEstado(c), fila: errores.find((e) => e.car === c.car)?.fila })),
      };
    }
    return {
      loteId: l.id, registro: l.registro, origen: l.origen, estado: l.estado, nombreArchivo: l.nombre_archivo,
      filasLeidas: l.filas_leidas, filasRechazadas: l.filas_rechazadas, nuevos: l.nuevos, seMantienen: l.se_mantienen,
      excluidosSire: l.excluidos_sire, mensaje: l.mensaje,
      errores: errores.filter((e) => !e.aviso).slice(0, 100).map(({ fila, mensaje }) => ({ fila, mensaje })),
      avisos: errores.filter((e) => e.aviso).map(({ fila, mensaje }) => ({ fila, mensaje })),
      archivoRepetido: l.estado === 'PREVIA' ? l.repetido : null, totales, cambios,
    };
  }

  /** Compara la propuesta recién descargada de SUNAT contra los comprobantes actuales del mes, sin modificar nada. */
  async compararLote(ctx: Contexto, clienteId: string, anioMes: string, loteId: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const lote = await this.loteDelMes(db, clienteId, anioMes, loteId);
      if (lote.estado === 'EN_PROCESO' || lote.estado === 'FALLIDO') {
        return { estado: lote.estado, mensaje: lote.mensaje };
      }
      if (lote.estado !== 'DESCARGADO') {
        return { estado: 'FALLIDO', mensaje: 'La comparación temporal ya venció. Vuelve a pulsar «Comparar con SUNAT».' };
      }
      const { rows: arch } = await db.query<{ contenido_cifrado: Buffer }>('SELECT contenido_cifrado FROM lote_archivo WHERE lote_id = $1', [loteId]);
      const contenido = this.cifrado.descifrarBytes(arch[0].contenido_cifrado);
      let lectura: LecturaSire;
      let periodo: Periodo;
      try {
        periodo = await this.periodoExistente(db, clienteId, anioMes);
        const texto = textoDelArchivo(lote.nombre_archivo ?? 'sire.zip', contenido);
        lectura = (await this.leer(db, periodo, clienteId, anioMes, lote.registro, texto, contenido, actor, origen, lote.nombre_archivo)).lectura;
      } catch (e) {
        const mensaje = (e as { response?: { mensaje?: string } }).response?.mensaje ?? (e as Error).message;
        await db.query(`UPDATE lote_ingesta SET estado = 'FALLIDO', mensaje = $2 WHERE id = $1`, [loteId, mensaje]);
        return { estado: 'FALLIDO', mensaje };
      }
      const { rows: locales } = await db.query<{
        car: string; serie: string; numero: string; ruc: string | null; razonSocial: string | null; fecha: string;
        baseGravada: number; igv: number; total: number; moneda: string; estadoRevision: string; motivoExclusion: string | null;
      }>(
        `SELECT car, serie, numero, ruc_contraparte AS ruc, razon_social_contraparte AS "razonSocial",
                to_char(fecha_emision, 'DD/MM/YYYY') AS fecha, base_gravada::float AS "baseGravada", igv::float AS igv,
                total::float AS total, moneda, estado_revision AS "estadoRevision", motivo_exclusion AS "motivoExclusion"
           FROM comprobante WHERE cliente_id = $1 AND periodo_id = $2 AND registro = $3`,
        [clienteId, periodo.id, lote.registro],
      );
      const mapaLocal = new Map(locales.map((c) => [c.car, c]));
      const mapaSunat = new Map(lectura.comprobantes.map((f) => [f.car, f]));
      const red = (n: number) => Math.round(n * 100) / 100;

      const soloEnSunat: Array<{ documento: string; ruc: string | null; razonSocial: string | null; fecha: string; total: number; moneda: string }> = [];
      const conDiferencia: Array<{ documento: string; ruc: string | null; razonSocial: string | null; totalSistema: number; totalSunat: number; diferencia: number }> = [];
      const excluidosEnSistema: Array<{ documento: string; ruc: string | null; razonSocial: string | null; total: number; motivo: string | null }> = [];
      let iguales = 0;

      for (const f of lectura.comprobantes) {
        const doc = `${f.serie}-${f.numero}`;
        const totSunat = red(f.total / 100);
        const loc = mapaLocal.get(f.car);
        if (!loc) {
          soloEnSunat.push({ documento: doc, ruc: f.nroDocContraparte, razonSocial: f.razonSocialContraparte, fecha: f.fechaEmision, total: totSunat, moneda: f.moneda });
          continue;
        }
        if (loc.estadoRevision === 'EXCLUIDA') {
          excluidosEnSistema.push({ documento: doc, ruc: loc.ruc, razonSocial: loc.razonSocial, total: totSunat, motivo: loc.motivoExclusion });
          continue;
        }
        const difTotal = red(loc.total - totSunat);
        const difIgv = red(loc.igv - red(f.igv / 100));
        const difBase = red(loc.baseGravada - red(f.baseGravada / 100));
        if (Math.abs(difTotal) > 0.02 || Math.abs(difIgv) > 0.02 || Math.abs(difBase) > 0.02) {
          conDiferencia.push({ documento: doc, ruc: loc.ruc, razonSocial: loc.razonSocial, totalSistema: red(loc.total), totalSunat: totSunat, diferencia: difTotal });
        } else {
          iguales++;
        }
      }

      const soloEnSistema = locales
        .filter((c) => c.estadoRevision !== 'EXCLUIDA' && !mapaSunat.has(c.car))
        .map((c) => ({ documento: `${c.serie}-${c.numero}`, ruc: c.ruc, razonSocial: c.razonSocial, fecha: c.fecha, total: red(c.total), estadoRevision: c.estadoRevision }));

      const totalSistema = red(locales.filter((c) => c.estadoRevision !== 'EXCLUIDA').reduce((s, c) => s + c.total, 0));
      const totalSunat = red(lectura.comprobantes.reduce((s, f) => s + f.total / 100, 0));
      const cuadra = soloEnSunat.length === 0 && soloEnSistema.length === 0 && conDiferencia.length === 0;

      // Descartar lote temporal: esta operación es de solo lectura y no altera comprobantes.
      await db.query(`UPDATE lote_ingesta SET estado = 'DESCARTADO', filas = NULL WHERE id = $1`, [loteId]);
      await db.query('DELETE FROM lote_archivo WHERE lote_id = $1', [loteId]);

      return {
        estado: 'LISTO',
        cuadra,
        iguales,
        totalEnSunat: lectura.comprobantes.length,
        totalEnSistema: locales.filter((c) => c.estadoRevision !== 'EXCLUIDA').length,
        totales: { sistema: totalSistema, sunat: totalSunat, diferencia: red(totalSistema - totalSunat) },
        soloEnSunat,
        soloEnSistema,
        conDiferencia,
        excluidosEnSistema,
      };
    });
  }

  private async periodoExistente(db: PoolClient, clienteId: string, anioMes: string): Promise<Periodo> {
    const { rows } = await db.query<Periodo>(
      `SELECT p.id, p.estado, c.ruc, c.estado AS cliente_estado
         FROM periodo p JOIN cliente c ON c.id = p.cliente_id WHERE p.cliente_id = $1 AND p.anio_mes = $2`,
      [clienteId, anioMes],
    );
    const p = rows[0];
    if (!p) throw new NotFoundException({ mensaje: `${nombrePeriodo(anioMes)} no está abierto para esta empresa.` });
    if (p.cliente_estado !== 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa está dada de baja.' });
    return p;
  }

  private async periodoEditable(db: PoolClient, clienteId: string, anioMes: string): Promise<Periodo> {
    const { rows } = await db.query<Periodo>(
      `SELECT p.id, p.estado, c.ruc, c.estado AS cliente_estado
         FROM periodo p JOIN cliente c ON c.id = p.cliente_id WHERE p.cliente_id = $1 AND p.anio_mes = $2`,
      [clienteId, anioMes],
    );
    const p = rows[0];
    if (!p) throw new NotFoundException({ mensaje: `${nombrePeriodo(anioMes)} no está abierto para esta empresa.` });
    if (p.cliente_estado !== 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa está dada de baja.' });
    if (!ESTADOS_EDITABLES.includes(p.estado)) {
      throw new ConflictException({ mensaje: 'El mes ya fue enviado a revisión o validado: no se pueden cargar comprobantes. Pide al contador que lo devuelva o lo reabra.' });
    }
    return p;
  }

  private async loteDelMes(db: PoolClient, clienteId: string, anioMes: string, loteId: string, bloquear = false) {
    const { rows } = await db.query(
      `SELECT l.* FROM lote_ingesta l JOIN periodo p ON p.id = l.periodo_id
        WHERE l.id = $1 AND l.cliente_id = $2 AND p.anio_mes = $3 ${bloquear ? 'FOR UPDATE OF l' : ''}`,
      [loteId, clienteId, anioMes],
    );
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Carga no encontrada.' });
    return rows[0];
  }
}
