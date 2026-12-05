import {
  MOTIVOS_EXCLUSION, NOMBRE_ESTADO_REVISION, NOMBRE_REGISTRO, NOMBRE_SEVERIDAD, nombrePeriodo,
  type ColumnaSire, type EstadoPeriodo, type EstadoRevision, type Registro, type Severidad,
} from '@rer/compartido';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, descargar, ErrorApi } from '../api';
import { useAvisos } from '../componentes/avisos';
import { Icono } from '../componentes/iconos';
import { Aviso, Ayuda, Campo, Cargando, Insignia, Migas, Modal, PaginacionTabla, useEnvio, Vacio } from '../componentes/ui';
import { etiquetaOrigenSire, fecha, fechaHora, formatoMoneda, navegarPestanas, soles, useTitulo } from '../formato';
import { useSesion } from '../sesion';
import './comprobantes-vista.css';

const nombreEstado = (e: string) => NOMBRE_ESTADO_REVISION[e as EstadoRevision] ?? e;
const ruta = (r: Registro) => (r === 'COMPRA' ? 'compras' : 'ventas');

interface ResumenEstado {
  estado: string;
  cantidad: number;
  base: number;
  igv: number;
  noGravado: number;
  total: number;
}

export interface Lote {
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
  avisos: Array<{ fila: number; mensaje: string }>;
  mensaje: string | null;
  archivoRepetido: { fechaHora: string; usuario: string } | null;
  totales: { base: number; igv: number; total: number } | null;
  cambios: { cargados: number; salen: ComprobanteAfectado[]; conError: ComprobanteAfectado[] } | null;
}

interface ComprobanteAfectado {
  car: string;
  ruc: string | null;
  razonSocial: string | null;
  documento: string;
  total: number;
  fila?: number;
}

function TablaAfectados({ filas, conFila = false }: { filas: ComprobanteAfectado[]; conFila?: boolean }) {
  return (
    <table className="tabla tabla-compacta">
      <thead><tr>{conFila && <th>Fila</th>}<th>Documento</th><th>RUC / Doc.</th><th>Razón social</th><th className="num">Total S/</th></tr></thead>
      <tbody>
        {filas.map((c) => (
          <tr key={c.car}>
            {conFila && <td>{c.fila ?? '—'}</td>}
            <td className="mono">{c.documento}</td>
            <td className="mono">{c.ruc ?? '—'}</td>
            <td>{c.razonSocial ?? '—'}</td>
            <td className="num">{soles(c.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface Alerta {
  codigo: string;
  nombre: string;
  version: number;
  severidad: Severidad;
  mensaje: string;
  descripcion?: string;
}

interface Fila {
  id: string;
  tipo: string;
  tipoNombre: string | null;
  serie: string;
  numero: string;
  tipoDoc: string;
  nroDoc: string;
  razonSocial: string | null;
  rucValido: boolean | null;
  tasaIgv: number;
  estado: EstadoRevision;
  motivoExclusion: string | null;
  modifica: { documento: string; enSistema: boolean } | null;
  origen: 'ARCHIVO' | 'API';
  alertas: Alerta[];
  sire: Record<string, string>;
}

interface Lista {
  totalFilas: number;
  filas: Fila[];
  resumen: ResumenEstado[];
  alertas: Array<{ codigo: string; nombre: string; severidad: Severidad; cantidad: number }>;
  ids: string[];
  columnas: ColumnaSire[];
  totales: { cantidad: number; importes: Record<string, number> };
}

interface Decision {
  cambiados: number;
  sinCambio: number;
  anteriores: Array<{ id: string; estado: EstadoRevision; motivo: string | null }>;
  mensaje: string;
}

const ICONO_SEVERIDAD: Record<Severidad, 'alerta' | 'info'> = { CRITICA: 'alerta', ALTA: 'alerta', MEDIA: 'alerta', INFO: 'info' };
const ORIGEN: Record<Fila['origen'], string> = { ARCHIVO: 'Archivo de SIRE', API: 'API de SIRE' };
const sinDocumento = (nro: string) => ['0', '-', ''].includes(nro ?? '');
const esImportacionSinTercero = (f: Pick<Fila, 'tipo' | 'razonSocial'>) => !f.razonSocial && (f.tipo === '50' || f.tipo === '53');
const nombreTercero = (f: Pick<Fila, 'tipo' | 'razonSocial'>) =>
  f.razonSocial || (f.tipo === '50' ? 'Aduanas (DUA de importación)' : f.tipo === '53' ? 'Aduanas / Courier (importación)' : 'Sin identificar');
const ESTADOS_EDITABLES = ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'];

/** ¿Se puede decidir en este mes? Igual que la API: en preparación, o en revisión solo el contador. */
export function mesEditable(estadoMes: string | undefined, puedeValidar: boolean) {
  return !!estadoMes && (ESTADOS_EDITABLES.includes(estadoMes) || (estadoMes === 'EN_REVISION_HUMANA' && puedeValidar));
}

export interface ResumenComprobantesMes {
  comprasTotal: number;
  comprasPorRevisar: number;
  ventasTotal: number;
  ventasPorRevisar: number;
}

/** A11 a A14 en la ficha de la empresa: obtener los comprobantes del mes y ver cuánto falta revisar. */
export function ComprobantesDelMes({
  clienteId, anioMes, editable, conCredencial, activa = true, estadoMes, onResumenCambio,
}: {
  clienteId: string; anioMes: string; editable: boolean; conCredencial: boolean; activa?: boolean; estadoMes?: EstadoPeriodo;
  onResumenCambio?: (r: ResumenComprobantesMes) => void;
}) {
  const { puede } = useSesion();
  const avisar = useAvisos();
  const base = `/empresas/${clienteId}/periodos/${anioMes}`;
  const [resumen, setResumen] = useState<Record<Registro, { estados: ResumenEstado[]; conAlertas: number }> | null>(null);
  const [importar, setImportar] = useState<Registro | null>(null);
  const [previa, setPrevia] = useState<Lote | null>(null);
  const [descarga, setDescarga] = useState<{ registro: Registro; lote: Lote | null; error: string | null } | null>(null);
  const reloj = useRef<number>();
  const onResumenRef = useRef(onResumenCambio);
  onResumenRef.current = onResumenCambio;

  const cargar = useCallback(async () => {
    const [c, v] = await Promise.all((['COMPRA', 'VENTA'] as const).map((r) =>
      api<{ resumen: ResumenEstado[]; totalFilas: number }>('GET', `${base}/comprobantes?registro=${r}&porPagina=1&alerta=TODAS`)));
    setResumen({ COMPRA: { estados: c.resumen, conAlertas: c.totalFilas }, VENTA: { estados: v.resumen, conAlertas: v.totalFilas } });
    onResumenRef.current?.({
      comprasTotal: c.resumen.reduce((s, f) => s + f.cantidad, 0),
      comprasPorRevisar: c.resumen.find((f) => f.estado === 'POR_REVISAR')?.cantidad ?? 0,
      ventasTotal: v.resumen.reduce((s, f) => s + f.cantidad, 0),
      ventasPorRevisar: v.resumen.find((f) => f.estado === 'POR_REVISAR')?.cantidad ?? 0,
    });
  }, [base]);

  useEffect(() => {
    void cargar();
    return () => window.clearTimeout(reloj.current);
  }, [cargar]);

  // A12: se consulta el lote cada 2 s hasta que el worker trae el archivo o falla.
  const seguir = (registro: Registro, loteId: string) => {
    window.clearTimeout(reloj.current);
    reloj.current = window.setTimeout(async () => {
      try {
        const l = await api<Lote>('GET', `${base}/importaciones/${loteId}`);
        if (l.estado === 'PREVIA') {
          setDescarga(null);
          setPrevia(l);
        } else if (l.estado === 'FALLIDO') {
          setDescarga({ registro, lote: l, error: l.mensaje });
        } else {
          setDescarga({ registro, lote: l, error: null });
          seguir(registro, loteId);
        }
      } catch (e) {
        setDescarga({ registro, lote: null, error: (e as Error).message });
      }
    }, 2000);
  };

  const pedirDescarga = async (registro: Registro) => {
    setDescarga({ registro, lote: null, error: null });
    try {
      const { loteId } = await api<{ loteId: string }>('POST', `${base}/descargas-sire`, { registro });
      seguir(registro, loteId);
    } catch (e) {
      setDescarga({ registro, lote: null, error: (e as Error).message });
    }
  };

  const terminar = (texto?: string) => {
    setPrevia(null);
    setImportar(null);
    if (texto) avisar({ tipo: 'exito', texto });
    void cargar();
  };

  const puedeCargar = editable && activa && puede('datos.obtener');
  const motivoSoloLectura = !activa
    ? 'La empresa está dada de baja: los comprobantes son de solo lectura.'
    : !editable
      ? (estadoMes === 'EN_REVISION_HUMANA'
        ? 'El mes está en revisión del contador: no se pueden cargar comprobantes.'
        : 'El mes ya fue validado o declarado: no se pueden cargar comprobantes.')
      : !puede('datos.obtener')
        ? 'Tu rol es de solo lectura: puedes revisar los comprobantes pero no cargar nuevos archivos.'
        : null;

  return (
    <div className="ficha-comprobantes-bloque">
      {motivoSoloLectura && <Aviso tipo="info">{motivoSoloLectura}</Aviso>}
      {puedeCargar && !conCredencial && (
        <Aviso tipo="info" titulo="La empresa aún no tiene credenciales SIRE">
          La descarga automática desde SUNAT no está disponible todavía. Puedes cargar tus registros ahora mismo con <strong>Importar compras</strong> e <strong>Importar ventas</strong>.
        </Aviso>
      )}
      {!resumen ? <Cargando /> : (
        <div className="registros">
          {(['COMPRA', 'VENTA'] as const).map((r) => {
            const { estados, conAlertas } = resumen[r];
            const total = estados.reduce((s, f) => s + f.cantidad, 0);
            const porRevisar = estados.find((f) => f.estado === 'POR_REVISAR')?.cantidad ?? 0;
            const avance = total ? Math.round(((total - porRevisar) / total) * 100) : 0;
            const etiquetaImportar = r === 'COMPRA' ? 'Importar compras' : 'Importar ventas';
            return (
              <div key={r} className="registro">
                <h3>{NOMBRE_REGISTRO[r]}</h3>
                {total === 0 ? (
                  <p className="texto-suave">
                    {puedeCargar
                      ? (conCredencial
                        ? `Todavía no hay ${r === 'COMPRA' ? 'compras' : 'ventas'} cargadas. Descárgalas de SIRE o importa el archivo de la propuesta.`
                        : `Todavía no hay ${r === 'COMPRA' ? 'compras' : 'ventas'} cargadas. Importa el archivo de la propuesta descargado de SUNAT.`)
                      : !activa
                        ? 'No se cargaron comprobantes en este mes.'
                        : 'Todavía no hay comprobantes cargados para este mes.'}
                  </p>
                ) : (
                  <>
                    <div className="avance" role="img" aria-label={`${avance} % decididos`}>
                      <div className="avance-barra"><span style={{ width: `${avance}%` }} /></div>
                      <small>{total - porRevisar} de {total} decididos{porRevisar > 0 ? ` · faltan ${porRevisar}` : ''}</small>
                    </div>
                    <ul className="conteos">
                      {estados.map((f) => (
                        <li key={f.estado}>
                          <Link to={`/empresas/${clienteId}/comprobantes/${ruta(r)}?estado=${f.estado}`} className="conteo">
                            <Insignia estado={f.estado} texto={nombreEstado(f.estado)} />
                            <span className="conteo-cantidad">{f.cantidad}</span>
                            <span className="texto-suave conteo-importe">S/ {soles(f.total)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <div className="botones">
                  {total > 0 && <Link className="boton" to={`/empresas/${clienteId}/comprobantes/${ruta(r)}`}>Revisar {r === 'COMPRA' ? 'compras' : 'ventas'}</Link>}
                  {puedeCargar && (
                    <>
                      <button
                        type="button"
                        className={total === 0 && !conCredencial ? 'boton' : 'boton boton-secundario'}
                        onClick={() => setImportar(r)}
                      >
                        <Icono nombre="subir" tamano={16} /> {etiquetaImportar}
                      </button>
                      <button
                        type="button"
                        className="boton boton-secundario"
                        disabled={!conCredencial || (descarga?.registro === r && !descarga.error)}
                        onClick={() => pedirDescarga(r)}
                      >
                        <Icono nombre="nube" tamano={16} /> Descargar de SIRE
                      </button>
                    </>
                  )}
                </div>
                {puedeCargar && (
                  <small className="texto-suave bloque" style={{ marginTop: 8 }}>
                    {!conCredencial && <><strong>SIRE bloqueado:</strong> faltan credenciales SIRE. </>}
                    Propuesta desde SUNAT Operaciones en Línea › SIRE (<code>.txt</code>, <code>.csv</code> o <code>.zip</code>, máx. 10 MB).
                  </small>
                )}
                {total > 0 && conAlertas > 0 && (
                  <Link className="enlace-alerta" style={{ marginTop: 10 }} to={`/empresas/${clienteId}/comprobantes/${ruta(r)}?alerta=TODAS`}>
                    <Icono nombre="alerta" tamano={16} /> {conAlertas} {conAlertas === 1 ? 'comprobante con alertas' : 'comprobantes con alertas'}
                  </Link>
                )}
                {descarga?.registro === r && (
                  descarga.error
                    ? <Aviso tipo="error">{descarga.error} <button type="button" className="enlace" onClick={() => { setDescarga(null); setImportar(r); }}>{etiquetaImportar}</button></Aviso>
                    : <Aviso tipo="info"><span className="girando" aria-hidden="true" /> {descarga.lote?.mensaje ?? 'Pidiendo el archivo a SUNAT…'}</Aviso>
                )}
              </div>
            );
          })}
        </div>
      )}
      {resumen && resumen.COMPRA.estados.length + resumen.VENTA.estados.length > 0 && (
        <div className="botones" style={{ marginTop: 14 }}>
          <Link className="boton boton-secundario" to={`/empresas/${clienteId}/liquidacion`}><Icono nombre="calculadora" tamano={16} /> Ver declaración mensual (FV 621)</Link>
        </div>
      )}
      {importar && <ImportarArchivo base={base} registro={importar} onCerrar={() => setImportar(null)} onPrevia={(l) => { setImportar(null); setPrevia(l); }} />}
      {previa && <Previa base={base} lote={previa} onCerrar={() => terminar()} onListo={terminar} />}
    </div>
  );
}

function ImportarArchivo({ base, registro, onCerrar, onPrevia }: { base: string; registro: Registro; onCerrar: () => void; onPrevia: (l: Lote) => void }) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [encima, setEncima] = useState(false);
  const { enviando, error, enviar, limpiar } = useEnvio();
  const entrada = useRef<HTMLInputElement>(null);
  const grande = archivo && archivo.size > 10 * 1024 * 1024;
  const elegirOtro = () => {
    limpiar();
    setArchivo(null);
    if (entrada.current) {
      entrada.current.value = '';
      entrada.current.click();
    }
  };
  return (
    <Modal titulo={registro === 'COMPRA' ? 'Importar compras (RCE)' : 'Importar ventas (RVIE)'} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!archivo) return;
        const datos = new FormData();
        datos.append('registro', registro);
        datos.append('archivo', archivo);
        const r = await enviar(() => api<Lote>('POST', `${base}/importaciones`, datos));
        if (r) onPrevia(r);
      }}>
        <p className="texto-suave">Usa el archivo de la propuesta que se descarga en SUNAT (SIRE): .txt, .csv o .zip, hasta 10 MB. También se acepta si lo abriste y guardaste en Excel. Antes de cambiar algo verás un resumen.</p>
        <Aviso tipo="info">Sube el archivo completo, sin borrar filas ni cambiar datos. Para quitar un comprobante usa <b>Excluir</b> dentro del sistema: las filas que faltan pasan a «Excluido en SIRE» y las que se modificaron no se cargan.</Aviso>
        {error && (
          <Aviso tipo="error" titulo="No se pudo procesar el archivo">
            {error.message}{' '}
            <button type="button" className="enlace" style={{ margin: 0 }} onClick={elegirOtro}>
              Elegir otro archivo
            </button>
          </Aviso>
        )}
        <div className={`zona-archivo${encima ? ' encima' : ''}${archivo ? ' con-archivo' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => { e.preventDefault(); setEncima(false); limpiar(); setArchivo(e.dataTransfer.files?.[0] ?? null); }}>
          <Icono nombre="subir" tamano={28} />
          {archivo ? (
            <span><strong>{archivo.name}</strong> · {(archivo.size / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} KB</span>
          ) : <span>Arrastra el archivo aquí o</span>}
          <button type="button" className="boton boton-secundario" onClick={elegirOtro}>{archivo ? 'Elegir otro archivo' : 'Elegir archivo'}</button>
          <input ref={entrada} type="file" accept=".txt,.csv,.zip" className="oculto" aria-label="Archivo de SIRE" onChange={(e) => { limpiar(); setArchivo(e.target.files?.[0] ?? null); }} />
        </div>
        {grande && <p className="campo-error">El archivo pasa los 10 MB permitidos.</p>}
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !archivo || !!grande}>{enviando ? 'Leyendo…' : 'Ver resumen'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Previa({ base, lote, onCerrar, onListo }: { base: string; lote: Lote; onCerrar: () => void; onListo: (texto?: string) => void }) {
  const { enviando, error, enviar } = useEnvio();
  const cancelar = async () => {
    await enviar(() => api('POST', `${base}/importaciones/${lote.loteId}/descarte`));
    onListo('Carga cancelada. No cambió ningún comprobante.');
  };
  return (
    <Modal titulo={`Resumen antes de aplicar · ${NOMBRE_REGISTRO[lote.registro]}`} onCerrar={onCerrar} ancho={740}>
      <div className="previa-archivo">
        <span className="previa-archivo-nombre">
          <Icono nombre="documento" tamano={17} />
          <span className={lote.origen === 'API' ? undefined : 'mono'}>
            {lote.origen === 'API' ? 'Descargado desde SIRE' : lote.nombreArchivo}
          </span>
        </span>
        <span className="previa-archivo-filas">{lote.filasLeidas} filas leídas</span>
      </div>
      {lote.archivoRepetido && (
        <Aviso tipo="atencion" titulo="Archivo ya cargado anteriormente">
          Este mismo archivo ya se cargó el {fechaHora(lote.archivoRepetido.fechaHora)} por {lote.archivoRepetido.usuario}. ¿Quieres aplicarlo otra vez?
        </Aviso>
      )}
      {error && <Aviso tipo="error">{error.message}</Aviso>}
      <div className="previa-cifras">
        <div className={`previa-cifra${(lote.nuevos ?? 0) > 0 ? ' destacada' : ''}`}>
          <strong>{lote.nuevos}</strong>
          <span>Nuevos</span>
          <small>{lote.registro === 'COMPRA' ? 'Llegan «Por revisar»' : 'Llegan «Contabilizada»'}</small>
        </div>
        <div className="previa-cifra">
          <strong>{lote.seMantienen}</strong>
          <span>Se mantienen</span>
          <small>Conservan su estado actual</small>
        </div>
        <div className={`previa-cifra${(lote.excluidosSire ?? 0) > 0 ? ' alerta' : ''}`}>
          <strong>{lote.excluidosSire}</strong>
          <span>Ya no están en SIRE</span>
          <small>Pasan a «Excluido en SIRE»</small>
        </div>
        <div className={`previa-cifra${(lote.filasRechazadas ?? 0) > 0 ? ' error' : ''}`}>
          <strong>{lote.filasRechazadas}</strong>
          <span>Filas con error</span>
          <small>No se cargan</small>
        </div>
      </div>
      {lote.totales && (
        <div className="previa-totales">
          <div>
            <span>Base imponible</span>
            <strong>S/ {soles(lote.totales.base)}</strong>
          </div>
          <div>
            <span>IGV</span>
            <strong>S/ {soles(lote.totales.igv)}</strong>
          </div>
          <div className="previa-total-final">
            <span>Total del archivo</span>
            <strong>S/ {soles(lote.totales.total)}</strong>
          </div>
        </div>
      )}
      {lote.cambios && lote.cambios.salen.length > 0 && (
        <>
          {lote.cambios.salen.length > lote.cambios.cargados * 0.2 && (
            <Aviso tipo="error">
              <strong>Faltan {lote.cambios.salen.length} de {lote.cambios.cargados} comprobantes que ya estaban cargados.</strong> Si eliminaste filas en Excel,
              cancela y descarga el archivo de nuevo de SIRE. Si de verdad ya no están en SUNAT, puedes aplicar.
            </Aviso>
          )}
          <details open={lote.cambios.salen.length <= 20}>
            <summary>Pasarán a «Excluido en SIRE» ({lote.cambios.salen.length}): ya estaban cargados y el archivo no los trae</summary>
            <TablaAfectados filas={lote.cambios.salen} />
          </details>
        </>
      )}
      {lote.cambios && lote.cambios.conError.length > 0 && (
        <details open>
          <summary>No se actualizan ({lote.cambios.conError.length}): ya estaban cargados, pero su fila tiene error; se quedan como estaban</summary>
          <TablaAfectados filas={lote.cambios.conError} conFila />
        </details>
      )}
      {lote.avisos.length > 0 && (
        <Aviso tipo="info">
          {lote.avisos.length === 1
            ? `La fila ${lote.avisos[0].fila} no es un comprobante (por ejemplo, totales agregados en Excel): no se carga.`
            : `Las filas ${lote.avisos.map((a) => a.fila).join(', ')} no son comprobantes (por ejemplo, totales agregados en Excel): no se cargan.`}
        </Aviso>
      )}
      {lote.errores.length > 0 && (
        <details open>
          <summary>Reporte de errores ({lote.filasRechazadas})</summary>
          <table className="tabla tabla-compacta">
            <thead><tr><th>Fila</th><th>Motivo</th></tr></thead>
            <tbody>{lote.errores.map((e) => <tr key={e.fila}><td>{e.fila}</td><td>{e.mensaje}</td></tr>)}</tbody>
          </table>
        </details>
      )}
      <p className="previa-nota">
        <Icono nombre="info" tamano={16} />
        <span>Al aplicar, las reglas revisan el mes y dejan alertas; ningún comprobante cambia de estado por una alerta.</span>
      </p>
      <div className="acciones-modal">
        <button type="button" className="boton boton-secundario" disabled={enviando} onClick={cancelar}>Cancelar carga</button>
        <button type="button" className="boton" disabled={enviando} autoFocus onClick={async () => {
          const r = await enviar(() => api<Lote>('POST', `${base}/importaciones/${lote.loteId}/aplicacion`));
          if (r) onListo(`Listo: ${r.nuevos} nuevos, ${r.seMantienen} se mantienen y ${r.excluidosSire} pasaron a «Excluido en SIRE».`);
        }}>{enviando ? 'Aplicando…' : 'Aplicar carga'}</button>
      </div>
    </Modal>
  );
}

function etiquetaTotales(estado: string, cantidad: number) {
  const n = `${cantidad} ${cantidad === 1 ? 'comprobante' : 'comprobantes'}`;
  if (estado === '') return `Total en soles · ${n}, sin excluidos`;
  if (estado === 'EXCLUIDA') return `Total en soles · ${n} (informativo, no se declara)`;
  return `Total en soles · ${n}`;
}

function ChipsAlertas({ alertas, compacto = false }: { alertas: Alerta[]; compacto?: boolean }) {
  if (alertas.length === 0) return compacto ? <span className="texto-suave">—</span> : null;
  const visibles = compacto ? alertas.slice(0, 2) : alertas;
  return (
    <span className="chips-alerta" title={alertas.map((a) => `${a.nombre}: ${a.mensaje}`).join('\n')}>
      {visibles.map((a) => (
        <span key={a.codigo} className={`chip-alerta chip-${a.severidad.toLowerCase()}`}>
          <Icono nombre={ICONO_SEVERIDAD[a.severidad]} tamano={13} /> {a.nombre}
        </span>
      ))}
      {alertas.length > visibles.length && <span className="chip-mas">+{alertas.length - visibles.length}</span>}
    </span>
  );
}

const GUIA_ALERTA: Record<string, string> = {
  FECHA_FUERA_MES: 'Verifica si el comprobante está dentro del plazo legal (12 meses desde su emisión) para usar el crédito fiscal del IGV y si corresponde declararlo en este periodo.',
  MONEDA_EXTRANJERA: 'Confirma el tipo de cambio aplicado por SUNAT/SIRE y el importe equivalente en soles.',
  IMPORTACION: 'Revisa que la DUA o documento de courier corresponda a la empresa y que el IGV pagado en aduana coincida.',
  PROVEEDOR_OBSERVADO: 'Consulta el RUC en SUNAT: un proveedor No Habido puede invalidar el crédito fiscal si no se sustenta.',
  RUC_INVALIDO: 'Verifica el número de RUC del tercero en el comprobante original antes de contabilizarlo.',
  DUPLICADO: 'Comprueba si este comprobante ya fue contabilizado en este mes o en un periodo anterior.',
  NOTA_SIN_REFERENCIA: 'Verifica que el comprobante original que modifica esta nota esté registrado o haya sido declarado anteriormente.',
  MONTO_ATIPICO: 'Valida con el cliente si el importe corresponde a una operación real del giro del negocio.',
};

type Dialogo = { tipo: 'excluir'; ids: string[]; desdeFicha?: boolean } | { tipo: 'eliminar'; ids: string[] };

/**
 * A14 · Lista del mes con la vista resumida de SISCONT y la revisión: alertas de las reglas junto a cada
 * comprobante, filtros, búsqueda y decisiones individuales o masivas con «Deshacer».
 */
export function ListaComprobantes({ modoTablaTributaria = false }: { modoTablaTributaria?: boolean }) {
  const { id, registro: rutaRegistro } = useParams();
  const registro: Registro = rutaRegistro === 'ventas' ? 'VENTA' : 'COMPRA';
  const { periodo, puede } = useSesion();
  const avisar = useAvisos();
  const [parametros, setParametros] = useSearchParams();
  const estado = parametros.get('estado') ?? '';
  const alerta = parametros.get('alerta') ?? '';
  const orden = parametros.get('orden') ?? 'fecha';
  const [buscar, setBuscar] = useState(parametros.get('buscar') ?? '');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const [datos, setDatos] = useState<Lista | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [empresa, setEmpresa] = useState<{ razonSocial: string; estado: string } | null>(null);
  const [estadoMes, setEstadoMes] = useState<string | undefined>(undefined);
  const [compararAbierto, setCompararAbierto] = useState(false);
  const [detalle, setDetalle] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [mostrarColsEmpresa, setMostrarColsEmpresa] = useState(false);
  const [estadoExportacion, setEstadoExportacion] = useState<{ tipo: 'exito' | 'error'; mensaje: string } | null>(null);
  const busqueda = useRef<HTMLInputElement>(null);
  const botonExcluirFichaRef = useRef<HTMLButtonElement>(null);
  const base = `/empresas/${id}/periodos/${periodo}`;
  const editable = puede('comprobantes.decidir') && empresa?.estado === 'ACTIVO' && mesEditable(estadoMes, puede('periodo.validar'));

  useTitulo(
    modoTablaTributaria
      ? `Tabla tributaria · ${NOMBRE_REGISTRO[registro]} · ${nombrePeriodo(periodo)}`
      : `${NOMBRE_REGISTRO[registro]} · ${nombrePeriodo(periodo)}`,
  );

  const cerrarDetalle = useCallback((idCerrado?: string | null) => {
    const objetivo = idCerrado ?? detalle;
    setDetalle(null);
    if (objetivo) {
      window.setTimeout(() => {
        document.querySelector<HTMLElement>(`[data-doc-id="${objetivo}"]`)?.focus();
      }, 20);
    }
  }, [detalle]);

  const exportarExcel = async () => {
    setExportando(true);
    setEstadoExportacion(null);
    const lista = estado ? ({ POR_REVISAR: 'por_revisar', CONTABILIZADA: 'contabilizadas', EXCLUIDA: 'excluidas' } as Record<string, string>)[estado] : 'todas';
    const nombreArchivo = `${registro === 'COMPRA' ? 'Compras' : 'Ventas'}_${lista}_${periodo}.xlsx`;
    try {
      await descargar(`${base}/exportacion?registro=${registro}${estado ? `&estado=${estado}` : ''}`, nombreArchivo);
      setEstadoExportacion({ tipo: 'exito', mensaje: `Descarga lista: ${nombreArchivo}. Revisa la carpeta de descargas de tu navegador.` });
      avisar({ tipo: 'exito', texto: `Se descargó ${nombreArchivo}.` });
    } catch (e) {
      const msg = (e as Error).message || 'No se pudo generar el archivo Excel.';
      setEstadoExportacion({ tipo: 'error', mensaje: msg });
      avisar({ tipo: 'error', texto: msg });
    } finally {
      setExportando(false);
    }
  };

  const fijar = (clave: string, valor: string) => {
    const p = new URLSearchParams(parametros);
    if (valor) p.set(clave, valor);
    else p.delete(clave);
    setParametros(p, { replace: true });
    setPagina(1);
    setSeleccion(new Set());
  };

  useEffect(() => {
    api<{ razonSocial: string; estado: string }>('GET', `/empresas/${id}`).then(setEmpresa).catch(() => setEmpresa(null));
  }, [id]);
  useEffect(() => {
    setEstadoMes(undefined);
    api<{ estado: string }>('GET', `/empresas/${id}/periodos/${periodo}`).then((m) => setEstadoMes(m.estado)).catch(() => setEstadoMes(''));
  }, [id, periodo]);

  const cargar = useCallback(async () => {
    const q = new URLSearchParams({ registro, pagina: String(pagina), porPagina: String(porPagina) });
    if (estado) q.set('estado', estado);
    if (alerta) q.set('alerta', alerta);
    if (orden && orden !== 'fecha') q.set('orden', orden);
    if (buscar.trim()) q.set('buscar', buscar.trim());
    try {
      setDatos(await api<Lista>('GET', `${base}/comprobantes?${q}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [base, registro, estado, alerta, orden, buscar, pagina, porPagina]);

  useEffect(() => {
    const t = window.setTimeout(() => void cargar(), 200);
    return () => window.clearTimeout(t);
  }, [cargar]);
  useEffect(() => { setSeleccion(new Set()); setDetalle(null); setPagina(1); }, [registro, periodo]);
  useEffect(() => { setDetalle(null); }, [pagina, estado, alerta, buscar]);

  // Atajos: «/» busca y «Esc» quita la selección.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (e.key === '/' && !escribiendo) {
        e.preventDefault();
        busqueda.current?.focus();
      } else if (e.key === 'Escape' && !dialogo && detalle) {
        cerrarDetalle(detalle);
      } else if (e.key === 'Escape' && !dialogo && seleccion.size > 0) {
        setSeleccion(new Set());
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [dialogo, detalle, seleccion.size, cerrarDetalle]);

  const decidir = async (ids: string[], nuevo: EstadoRevision, motivo?: string, deshaciendo = false): Promise<boolean> => {
    setTrabajando(true);
    try {
      const r = await api<Decision>('POST', `${base}/comprobantes/decision`, { ids, estado: nuevo, motivo });
      setSeleccion(new Set());
      await cargar();
      if (deshaciendo) {
        avisar({ tipo: 'info', texto: 'Se deshizo el cambio.' });
      } else if (r.cambiados > 0) {
        avisar({ tipo: 'exito', texto: r.mensaje, accion: { etiqueta: 'Deshacer', hacer: () => deshacer(r.anteriores) } });
      } else {
        avisar({ tipo: 'info', texto: r.mensaje });
      }
      return true;
    } catch (e) {
      avisar({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo guardar la decisión.' });
      return false;
    } finally {
      setTrabajando(false);
    }
  };

  // «Deshacer» devuelve cada comprobante a su estado y motivo anteriores; queda en la bitácora como otro cambio.
  const deshacer = async (anteriores: Decision['anteriores']) => {
    const grupos = new Map<string, { estado: EstadoRevision; motivo: string | null; ids: string[] }>();
    for (const a of anteriores) {
      const clave = `${a.estado}|${a.motivo ?? ''}`;
      const g = grupos.get(clave) ?? { estado: a.estado, motivo: a.motivo, ids: [] };
      g.ids.push(a.id);
      grupos.set(clave, g);
    }
    for (const g of grupos.values()) await decidir(g.ids, g.estado, g.motivo ?? undefined, true);
  };

  const filas = datos?.filas ?? [];
  const idsPagina = filas.map((f) => f.id);
  const todaLaPagina = idsPagina.length > 0 && idsPagina.every((i) => seleccion.has(i));
  const alternar = (fid: string) => setSeleccion((s) => {
    const n = new Set(s);
    if (n.has(fid)) n.delete(fid);
    else n.add(fid);
    return n;
  });
  const alternarPagina = () => setSeleccion((s) => {
    const n = new Set(s);
    if (todaLaPagina) idsPagina.forEach((i) => n.delete(i));
    else idsPagina.forEach((i) => n.add(i));
    return n;
  });
  const marcados = [...seleccion];
  const paginas = datos ? Math.max(1, Math.ceil(datos.totalFilas / porPagina)) : 1;
  const tercero = registro === 'COMPRA' ? 'Proveedor' : 'Cliente';
  const conteo = (e: string) => datos?.resumen.find((r) => r.estado === e)?.cantidad ?? 0;
  const totalMes = datos?.resumen.reduce((s, r) => s + r.cantidad, 0) ?? 0;
  const filasPorId = useMemo(() => new Map(filas.map((f) => [f.id, f])), [filas]);
  const mesCerrado = estadoMes === '';
  const motivoSoloLecturaLista = !mesCerrado && estadoMes !== undefined && !editable
    ? (empresa?.estado === 'BAJA'
      ? 'La empresa está dada de baja: los comprobantes son de solo lectura.'
      : !puede('comprobantes.decidir')
        ? 'Tu rol es de solo lectura: puedes consultar los comprobantes pero no modificar su estado.'
        : estadoMes === 'EN_REVISION_HUMANA'
          ? 'El mes está en revisión del contador: solo él puede cambiar comprobantes.'
          : 'El mes ya fue validado o declarado: los comprobantes son de solo lectura.')
    : null;

  return (
    <div className="revision-pagina">
      <Migas pasos={
        modoTablaTributaria
          ? [
              { texto: puede('cartera.asignar') ? 'Empresas' : 'Mis empresas', a: '/empresas' },
              { texto: empresa?.razonSocial ?? '…', a: `/empresas/${id}` },
              { texto: `${NOMBRE_REGISTRO[registro]} · ${nombrePeriodo(periodo)}`, a: `/empresas/${id}/comprobantes/${ruta(registro)}` },
              { texto: 'Tabla tributaria SIRE' },
            ]
          : [
              { texto: puede('cartera.asignar') ? 'Empresas' : 'Mis empresas', a: '/empresas' },
              { texto: empresa?.razonSocial ?? '…', a: `/empresas/${id}` },
              { texto: `${NOMBRE_REGISTRO[registro]} · ${nombrePeriodo(periodo)}` },
            ]
      } />
      <div className="encabezado">
        <div>
          <h1>
            {modoTablaTributaria ? `Tabla tributaria SIRE · ${NOMBRE_REGISTRO[registro]}` : `${NOMBRE_REGISTRO[registro]} · ${nombrePeriodo(periodo)}`}
          </h1>
          <p className="texto-suave">
            {modoTablaTributaria
              ? `Columnas tributarias completas de ${nombrePeriodo(periodo)} con totales en soles.`
              : registro === 'COMPRA'
                ? 'Decide con el cliente qué compras se contabilizan. Las alertas avisan; la decisión es tuya.'
                : 'Las ventas llegan para contabilizar. Desmarca solo las que no son de la empresa.'}
            <Ayuda titulo="Cómo se revisa">
              <span><b>Por revisar</b>: todavía nadie decidió. <b>Contabilizada</b>: entra a la declaración. <b>Excluida</b>: no entra; el motivo es obligatorio y se puede revertir.</span>
              <span><b>Eliminar</b> borra el comprobante; vuelve si lo traes otra vez de SIRE. Si no corresponde a la empresa, mejor exclúyelo.</span>
              <span>Alertas: <b>Crítica</b> y <b>Alta</b> conviene revisarlas antes de decidir; <b>Media</b> es un aviso; <b>Informativa</b> solo da contexto.</span>
            </Ayuda>
          </p>
        </div>
        <div className="botones revision-acciones">
          {modoTablaTributaria ? (
            <Link className="boton btn-tributaria" to={`/empresas/${id}/comprobantes/${ruta(registro)}`}>
              <Icono nombre="flechaIzquierda" tamano={15} /> Vista resumida
            </Link>
          ) : (
            <Link
              className="boton btn-tributaria"
              to={`/empresas/${id}/comprobantes/${ruta(registro)}/tabla-tributaria`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icono nombre="documento" tamano={16} /> Ver tabla tributaria
            </Link>
          )}
          <Link className="boton boton-secundario" to={`/empresas/${id}/comprobantes/${registro === 'COMPRA' ? 'ventas' : 'compras'}${modoTablaTributaria ? '/tabla-tributaria' : ''}`}>
            Ir a {registro === 'COMPRA' ? 'ventas' : 'compras'} <Icono nombre="flechaDerecha" tamano={14} />
          </Link>
          {puede('comprobantes.exportar') && totalMes > 0 && (
            <button type="button" className="boton btn-excel" disabled={exportando} onClick={() => void exportarExcel()}>
              {exportando ? <span className="girando" aria-hidden="true" /> : <Icono nombre="descargar" tamano={16} />}
              {exportando ? 'Preparando Excel…' : `Exportar a Excel${estado ? ` (${nombreEstado(estado).toLowerCase()})` : ''}`}
            </button>
          )}
          {puede('datos.obtener') && (
            <button type="button" className="boton boton-secundario" onClick={() => setCompararAbierto(true)}>
              <Icono nombre="check" tamano={16} /> Comparar con SUNAT
            </button>
          )}
          <Link className="boton btn-liquidacion" to={`/empresas/${id}/liquidacion`}><Icono nombre="calculadora" tamano={16} /> Declaración mensual (FV 621)</Link>
          {editable && (
            <button type="button" className="boton btn-reglas" disabled={trabajando} onClick={async () => {
              try {
                const r = await api<{ mensaje: string }>('POST', `${base}/alertas/evaluacion`);
                avisar({ tipo: 'exito', texto: r.mensaje });
                await cargar();
              } catch (e) {
                avisar({ tipo: 'error', texto: (e as Error).message });
              }
            }}><Icono nombre="refrescar" tamano={16} /> Aplicar reglas</button>
          )}
        </div>
      </div>

      {estadoExportacion && (
        <Aviso
          tipo={estadoExportacion.tipo}
          titulo={estadoExportacion.tipo === 'exito' ? 'Exportación completada' : 'No se pudo exportar a Excel'}
        >
          {estadoExportacion.mensaje}{' '}
          {estadoExportacion.tipo === 'error' ? (
            <button type="button" className="enlace" style={{ margin: 0 }} onClick={() => void exportarExcel()}>
              Reintentar exportación
            </button>
          ) : (
            <button type="button" className="enlace" style={{ margin: 0 }} onClick={() => setEstadoExportacion(null)}>
              Cerrar aviso
            </button>
          )}
        </Aviso>
      )}

      {motivoSoloLecturaLista && <Aviso tipo="info">{motivoSoloLecturaLista}</Aviso>}

      {mesCerrado ? (
        <Vacio titulo={`El mes de ${nombrePeriodo(periodo)} no está abierto para esta empresa`}>
          {puede('datos.obtener')
            ? 'Abre el mes desde la ficha de la empresa para cargar y revisar comprobantes.'
            : 'Pide al analista o contador que abra el mes en la ficha de la empresa.'}{' '}
          <Link to={`/empresas/${id}`}>Ir a la ficha</Link>
        </Vacio>
      ) : (
        <>
      <div className="revision-tabs-barra">
        <div
          className="revision-tabs"
          role="tablist"
          aria-label="Estado de revisión"
          onKeyDown={(e) => navegarPestanas(e, ['', 'POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA'] as const, estado, (v) => fijar('estado', v))}
        >
          {['', 'POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA'].map((e) => (
            <button key={e} type="button" role="tab" className="revision-tab" aria-selected={estado === e} onClick={() => fijar('estado', e)}>
              <span>{e ? nombreEstado(e) : 'Todos'}</span>
              <span className="revision-tab-contador">{datos ? (e ? conteo(e) : totalMes) : '·'}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="revision-toolbar">
        <label className="buscador revision-buscador">
          <Icono nombre="buscar" tamano={16} />
          <input ref={busqueda} type="search" placeholder="Buscar serie-número, RUC o nombre" value={buscar} aria-label="Buscar comprobante"
            onChange={(e) => { setBuscar(e.target.value); setPagina(1); }} />
        </label>
        <select value={alerta} onChange={(e) => fijar('alerta', e.target.value)} aria-label="Filtrar por alerta" className="revision-select">
          <option value="">Todas, con o sin alertas</option>
          <option value="TODAS">Solo con alertas por revisar</option>
          {(['CRITICA', 'ALTA', 'MEDIA', 'INFO'] as const).map((s) => <option key={s} value={s}>Alertas de severidad {NOMBRE_SEVERIDAD[s].toLowerCase()}</option>)}
          {datos?.alertas.map((a) => <option key={a.codigo} value={a.codigo}>{a.nombre} ({a.cantidad})</option>)}
        </select>
        <select value={orden} onChange={(e) => fijar('orden', e.target.value === 'fecha' ? '' : e.target.value)} aria-label="Ordenar comprobantes" className="revision-select">
          <option value="fecha">Orden: fecha de emisión</option>
          <option value="total_desc">Orden: mayor importe</option>
          <option value="total_asc">Orden: menor importe</option>
          <option value="tercero">Orden: {tercero.toLowerCase()} (A-Z)</option>
        </select>
        {modoTablaTributaria && (
          <button
            type="button"
            className="boton boton-secundario"
            aria-pressed={mostrarColsEmpresa}
            onClick={() => setMostrarColsEmpresa((v) => !v)}
          >
            {mostrarColsEmpresa ? 'Ocultar datos de empresa' : 'Mostrar datos de empresa'}
          </button>
        )}
      </div>

      {datos && datos.alertas.length > 0 && (
        <div className="bandeja" aria-label="Alertas del mes">
          {datos.alertas.map((a) => (
            <button key={a.codigo} type="button" className={`chip-alerta chip-${a.severidad.toLowerCase()}${alerta === a.codigo ? ' activo' : ''}`}
              aria-pressed={alerta === a.codigo} onClick={() => fijar('alerta', alerta === a.codigo ? '' : a.codigo)}>
              <Icono nombre={ICONO_SEVERIDAD[a.severidad]} tamano={13} /> {a.nombre} <b>{a.cantidad}</b>
            </button>
          ))}
          {alerta && <button type="button" className="enlace" onClick={() => fijar('alerta', '')}>Quitar filtro</button>}
        </div>
      )}

      {datos && totalMes > 0 && conteo('POR_REVISAR') === 0 && estadoMes && ESTADOS_EDITABLES.includes(estadoMes) && (
        <Aviso tipo="info">
          Todos los comprobantes de {NOMBRE_REGISTRO[registro].toLowerCase()} ya tienen decisión.{' '}
          <Link to={`/empresas/${id}/liquidacion`}>Ir a la declaración mensual (FV 621)</Link>
        </Aviso>
      )}

      {error && <Aviso tipo="error">{error}</Aviso>}
      {!datos ? <Cargando /> : datos.filas.length === 0 ? (
        totalMes === 0
          ? (
            <Vacio titulo="Todavía no hay comprobantes este mes">
              {editable && puede('datos.obtener')
                ? 'Vuelve a la ficha de la empresa para traerlos de SIRE o importar el archivo.'
                : 'No hay comprobantes cargados en este mes.'}{' '}
              <Link to={`/empresas/${id}`}>Ir a la ficha</Link>
            </Vacio>
          )
          : estado === 'POR_REVISAR' && !buscar.trim() && !alerta
            ? (
              <Vacio icono="check" titulo="No quedan comprobantes por revisar">
                Todos los comprobantes ya tienen decisión.{' '}
                <Link to={`/empresas/${id}/liquidacion`}>Ir a la liquidación</Link>
              </Vacio>
            )
            : (
              <Vacio icono="buscar" titulo="Ningún comprobante coincide con el filtro">
                <button type="button" className="enlace" onClick={() => { setBuscar(''); setParametros(new URLSearchParams(), { replace: true }); }}>Quitar filtros</button>
              </Vacio>
            )
      ) : (
        <>
          {editable && seleccion.size === 0 && registro === 'VENTA' && conteo('POR_REVISAR') > 0 && (
            <Aviso tipo="info">Hay {conteo('POR_REVISAR')} ventas por revisar. Marca la casilla de la cabecera y pulsa «Contabilizar» para hacerlo en un paso.</Aviso>
          )}
          <div className="revision-distribucion">
          <div className="revision-listado">
          {!modoTablaTributaria ? (
            <div className="tabla-contenedor revision-tabla">
              <table className="tabla tabla-adaptable">
                <caption className="oculto">{NOMBRE_REGISTRO[registro]} de {nombrePeriodo(periodo)}</caption>
                <thead><tr>
                  <th>{editable && <input type="checkbox" checked={todaLaPagina} onChange={alternarPagina} aria-label="Marcar todos los de esta página" />}</th>
                  <th>Documento</th><th>{tercero}</th><th>Total</th><th>Alertas</th><th>Estado</th>
                </tr></thead>
                <tbody>{filas.map((f) => (
                  <tr
                    key={f.id}
                    className={`fila-clic${detalle === f.id ? ' revision-fila-activa' : ''}`}
                    onClick={() => setDetalle(f.id)}
                  >
                    <td data-etiqueta="Seleccionar" onClick={(e) => e.stopPropagation()}>
                      {editable && <input type="checkbox" checked={seleccion.has(f.id)} onChange={() => alternar(f.id)} aria-label={`Marcar ${f.serie}-${f.numero}`} />}
                    </td>
                    <td data-principal="true"><button type="button" data-doc-id={f.id} className="revision-documento" onClick={(e) => { e.stopPropagation(); setDetalle(f.id); }} aria-label={`Ver comprobante ${f.serie}-${f.numero}`}>
                      <strong>{f.serie}-{f.numero}</strong><small>{f.tipoNombre ?? f.tipo}</small>
                      {f.modifica && <small className={f.modifica.enSistema ? 'revision-secundario' : 'texto-alerta'}>Modifica a {f.modifica.documento}{!f.modifica.enSistema && ' (no está cargado)'}</small>}
                    </button></td>
                    <td data-etiqueta={tercero}>
                      <strong>{nombreTercero(f)}</strong>
                      {!sinDocumento(f.nroDoc)
                        ? <small className="revision-secundario">RUC {f.nroDoc}</small>
                        : esImportacionSinTercero(f)
                          ? <small className="revision-secundario">SUNAT no incluye RUC nacional en tipo {f.tipo}</small>
                          : null}
                    </td>
                    <td data-etiqueta="Total" className="nowrap num">{formatoMoneda(f.sire['Total CP'], f.sire['Moneda'])}</td>
                    <td data-etiqueta="Alertas"><ChipsAlertas alertas={f.alertas} compacto /></td>
                    <td data-etiqueta="Estado"><Insignia estado={f.estado} texto={nombreEstado(f.estado)} />{f.motivoExclusion && <div className="motivo">{f.motivoExclusion}</div>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : (() => {
            const COLS_EMPRESA = new Set(['RUC', 'Ruc', 'Apellidos y Nombres o Razón social', 'Razon Social', 'Periodo']);
            const colsVisibles = mostrarColsEmpresa
              ? datos.columnas
              : datos.columnas.filter((c) => !COLS_EMPRESA.has(c.clave));
            return (
              <div className="tabla-contenedor tabla-sire-contenedor">
                <table className="tabla tabla-sire">
                  <caption className="oculto">{NOMBRE_REGISTRO[registro]} de {nombrePeriodo(periodo)}</caption>
                  <thead>
                    <tr>
                      <th className="fija fija-n">#</th>
                      <th className="fija fija-sel">
                        {editable && <input type="checkbox" checked={todaLaPagina} onChange={alternarPagina} aria-label="Marcar todos los de esta página" />}
                      </th>
                      <th className="fija fija-doc">Documento</th>
                      <th className="fija fija-tercero">{tercero}</th>
                      <th>Estado</th>
                      <th>Alertas</th>
                      <th>Origen</th>
                      {colsVisibles.map((c) => <th key={c.clave} className={c.importe ? 'num nowrap' : 'nowrap'}>{c.nombre}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {datos.filas.map((f, i) => (
                      <tr key={f.id} className={`fila-clic${seleccion.has(f.id) ? ' fila-marcada' : ''}${detalle === f.id ? ' revision-fila-activa' : ''}`} onClick={() => setDetalle(f.id)}>
                        <td className="fija fija-n num texto-suave">{(pagina - 1) * porPagina + i + 1}</td>
                        <td className="fija fija-sel" onClick={(e) => e.stopPropagation()}>
                          {editable && <input type="checkbox" checked={seleccion.has(f.id)} onChange={() => alternar(f.id)} aria-label={`Marcar ${f.serie}-${f.numero}`} />}
                        </td>
                        <td className="fija fija-doc">
                          <div className="fija-doc-inner">
                            <button type="button" data-doc-id={f.id} className="revision-documento" onClick={(e) => { e.stopPropagation(); setDetalle(f.id); }}>
                              <strong className="mono recorte bloque">{f.serie}-{f.numero}</strong>
                              <small className="recorte bloque" title={f.tipoNombre ?? f.tipo}>{f.tipo}{f.tipoNombre ? ` · ${f.tipoNombre}` : ''}</small>
                            </button>
                          </div>
                        </td>
                        <td className="fija fija-tercero">
                          <div className="fija-tercero-inner">
                            <span className="bloque recorte" style={{ fontWeight: 600 }} title={nombreTercero(f)}>{nombreTercero(f)}</span>
                            {!sinDocumento(f.nroDoc)
                              ? <small className="bloque mono texto-suave recorte">{f.nroDoc}</small>
                              : esImportacionSinTercero(f)
                                ? <small className="bloque texto-suave recorte">Importación tipo {f.tipo}</small>
                                : null}
                          </div>
                        </td>
                        <td className="nowrap"><Insignia estado={f.estado} texto={nombreEstado(f.estado)} />{f.motivoExclusion && <div className="motivo recorte" title={f.motivoExclusion}>{f.motivoExclusion}</div>}</td>
                        <td className="celda-alertas nowrap">
                          {f.alertas.length === 0 ? <span className="texto-suave">—</span> : (
                            <span className="chips-alerta chips-una-linea" title={f.alertas.map((a) => `${a.nombre}: ${a.mensaje}`).join('\n')}>
                              <span className={`chip-alerta chip-${f.alertas[0].severidad.toLowerCase()}`}>
                                <Icono nombre={ICONO_SEVERIDAD[f.alertas[0].severidad]} tamano={13} /> {f.alertas[0].nombre}
                              </span>
                              {f.alertas.length > 1 && <span className="chip-mas">+{f.alertas.length - 1}</span>}
                            </span>
                          )}
                        </td>
                        <td className="nowrap texto-suave">{ORIGEN[f.origen]}</td>
                        {colsVisibles.map((c) => (
                          <td key={c.clave} className={c.importe ? 'num nowrap' : 'nowrap'}>{c.importe ? soles(Number(f.sire[c.clave] || 0)) : (f.sire[c.clave] || '—')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} className="fija fija-pie">
                        <div className="fija-pie-texto" title={etiquetaTotales(estado, datos.totales.cantidad)}>
                          {etiquetaTotales(estado, datos.totales.cantidad)}
                        </div>
                      </td>
                      <td />
                      <td />
                      <td />
                      {colsVisibles.map((c) => (
                        <td key={c.clave} className="num nowrap">{c.clave in datos.totales.importes ? soles(datos.totales.importes[c.clave]) : ''}</td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            );
          })()}
          <PaginacionTabla
            pagina={pagina}
            totalPaginas={paginas}
            totalFilas={datos.totalFilas}
            porPagina={porPagina}
            opciones={[10, 20, 25]}
            onCambiarPagina={setPagina}
            onCambiarPorPagina={setPorPagina}
          />
          </div>
          {detalle && (
            <>
              <div className="revision-ficha-fondo" onClick={() => cerrarDetalle(detalle)} aria-hidden="true" />
              <FichaComprobante key={detalle} ruta={`${base}/comprobantes/${detalle}`} editable={!!editable} registro={registro}
                botonExcluirRef={botonExcluirFichaRef}
                onCerrar={() => cerrarDetalle(detalle)}
                onDecidir={async (nuevo) => { if (await decidir([detalle], nuevo)) cerrarDetalle(detalle); }}
                onExcluir={() => setDialogo({ tipo: 'excluir', ids: [detalle], desdeFicha: true })}
                onEliminar={() => setDialogo({ tipo: 'eliminar', ids: [detalle] })} />
            </>
          )}
          </div>
        </>
      )}
        </>
      )}

      {editable && seleccion.size > 0 && datos && (
        <div className="barra-seleccion" role="region" aria-label="Acciones con los comprobantes marcados">
          <span><strong>{seleccion.size}</strong> {seleccion.size === 1 ? 'marcado' : 'marcados'}</span>
          {datos.ids.length > seleccion.size && (
            <button type="button" className="enlace" onClick={() => setSeleccion(new Set(datos.ids))}>Marcar los {datos.ids.length} del filtro</button>
          )}
          <span className="separador" />
          <button type="button" className="boton" disabled={trabajando} onClick={() => decidir(marcados, 'CONTABILIZADA')}><Icono nombre="check" tamano={16} /> Contabilizar</button>
          <button type="button" className="boton boton-secundario" disabled={trabajando} onClick={() => setDialogo({ tipo: 'excluir', ids: marcados })}><Icono nombre="excluir" tamano={16} /> Excluir</button>
          {registro === 'COMPRA' && <button type="button" className="boton boton-secundario" disabled={trabajando} onClick={() => decidir(marcados, 'POR_REVISAR')}><Icono nombre="deshacer" tamano={16} /> Por revisar</button>}
          <button type="button" className="boton boton-peligro-suave" disabled={trabajando} onClick={() => setDialogo({ tipo: 'eliminar', ids: marcados })}><Icono nombre="papelera" tamano={16} /> Eliminar</button>
          <button type="button" className="boton-icono" aria-label="Quitar la selección" onClick={() => setSeleccion(new Set())}><Icono nombre="x" /></button>
        </div>
      )}

      {dialogo?.tipo === 'excluir' && (
        <Excluir
          registro={registro}
          cantidad={dialogo.ids.length}
          onCerrar={() => {
            const volverAFicha = dialogo.desdeFicha;
            setDialogo(null);
            if (volverAFicha) {
              window.setTimeout(() => botonExcluirFichaRef.current?.focus(), 20);
            }
          }}
          onConfirmar={async (motivo) => {
            if (await decidir(dialogo.ids, 'EXCLUIDA', motivo)) {
              setDialogo(null);
              cerrarDetalle(detalle);
            }
          }}
        />
      )}
      {dialogo?.tipo === 'eliminar' && (
        <Eliminar base={base} ids={dialogo.ids} filas={dialogo.ids.map((x) => filasPorId.get(x)).filter((x): x is Fila => !!x)}
          onCerrar={() => setDialogo(null)}
          onListo={async (mensaje) => {
            setDialogo(null);
            setDetalle(null);
            setSeleccion(new Set());
            avisar({ tipo: 'exito', texto: mensaje });
            await cargar();
          }} />
      )}
      {compararAbierto && (
        <ModalCompararSunat base={base} registro={registro} periodo={periodo} onCerrar={() => setCompararAbierto(false)} />
      )}
    </div>
  );
}

interface ResultadoComparacion {
  estado: 'EN_PROCESO' | 'FALLIDO' | 'LISTO';
  mensaje?: string;
  cuadra?: boolean;
  iguales?: number;
  totalEnSunat?: number;
  totalEnSistema?: number;
  totales?: { sistema: number; sunat: number; diferencia: number };
  soloEnSunat?: Array<{ documento: string; ruc: string | null; razonSocial: string | null; fecha: string; total: number; moneda: string }>;
  soloEnSistema?: Array<{ documento: string; ruc: string | null; razonSocial: string | null; fecha: string; total: number; estadoRevision: string }>;
  conDiferencia?: Array<{ documento: string; ruc: string | null; razonSocial: string | null; totalSistema: number; totalSunat: number; diferencia: number }>;
  excluidosEnSistema?: Array<{ documento: string; ruc: string | null; razonSocial: string | null; total: number; motivo: string | null }>;
}

function ModalCompararSunat({ base, registro, periodo, onCerrar }: { base: string; registro: Registro; periodo: string; onCerrar: () => void }) {
  const [res, setRes] = useState<ResultadoComparacion>({ estado: 'EN_PROCESO', mensaje: 'Conectando con SUNAT SIRE…' });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    let timer: number | undefined;
    (async () => {
      try {
        const { loteId } = await api<{ loteId: string }>('POST', `${base}/descargas-sire`, { registro, soloComparar: true });
        const consultar = async () => {
          if (!activo) return;
          try {
            const r = await api<ResultadoComparacion>('GET', `${base}/importaciones/${loteId}/comparacion`);
            if (!activo) return;
            setRes(r);
            if (r.estado === 'EN_PROCESO') {
              timer = window.setTimeout(() => void consultar(), 1500);
            }
          } catch (e) {
            if (activo) setError((e as Error).message);
          }
        };
        await consultar();
      } catch (e) {
        if (activo) setError((e as Error).message);
      }
    })();
    return () => {
      activo = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [base, registro]);

  const fmt = (n: number) => n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Modal titulo={`Comparar ${registro === 'COMPRA' ? 'compras' : 'ventas'} con SUNAT · ${nombrePeriodo(periodo)}`} onCerrar={onCerrar}>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {!error && res.estado === 'EN_PROCESO' && (
        <div style={{ padding: '12px 0' }}>
          <Cargando texto={res.mensaje || 'Consultando propuesta en SUNAT…'} />
          <p className="texto-suave" style={{ marginTop: 8 }}>Esta comparación es de solo lectura: no modifica ni borra ningún comprobante.</p>
        </div>
      )}
      {!error && res.estado === 'FALLIDO' && (
        <Aviso tipo="error">{res.mensaje || 'No se pudo obtener la propuesta desde SUNAT.'}</Aviso>
      )}
      {!error && res.estado === 'LISTO' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {res.cuadra ? (
            <Aviso tipo="exito" titulo="Cuadra al 100 % con SUNAT">
              Los {res.iguales} comprobantes activos coinciden exactamente con la propuesta de SUNAT
              {res.excluidosEnSistema && res.excluidosEnSistema.length > 0 ? ` (${res.excluidosEnSistema.length} excluidos manualmente en nuestro sistema).` : '.'}
            </Aviso>
          ) : (
            <Aviso tipo="atencion" titulo="Se encontraron diferencias frente a SUNAT">
              Revisa los comprobantes detallados abajo para prevenir errores en la declaración.
            </Aviso>
          )}
          {res.totales && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div className="tarjeta" style={{ padding: 10 }}>
                <span className="texto-suave">Nuestro sistema ({res.totalEnSistema})</span>
                <strong>S/ {fmt(res.totales.sistema)}</strong>
              </div>
              <div className="tarjeta" style={{ padding: 10 }}>
                <span className="texto-suave">SUNAT SIRE ({res.totalEnSunat})</span>
                <strong>S/ {fmt(res.totales.sunat)}</strong>
              </div>
              <div className="tarjeta" style={{ padding: 10 }}>
                <span className="texto-suave">Diferencia</span>
                <strong>S/ {fmt(res.totales.diferencia)}</strong>
              </div>
            </div>
          )}
          {res.soloEnSunat && res.soloEnSunat.length > 0 && (
            <div>
              <strong>En SUNAT pero no en nuestro sistema ({res.soloEnSunat.length})</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 160, overflowY: 'auto' }}>
                {res.soloEnSunat.map((x, i) => (
                  <li key={i}><code>{x.documento}</code> · {x.razonSocial || x.ruc || 'Sin nombre'} ({x.fecha}) · S/ {fmt(x.total)}</li>
                ))}
              </ul>
            </div>
          )}
          {res.soloEnSistema && res.soloEnSistema.length > 0 && (
            <div>
              <strong>En nuestro sistema pero no en SUNAT ({res.soloEnSistema.length})</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 160, overflowY: 'auto' }}>
                {res.soloEnSistema.map((x, i) => (
                  <li key={i}><code>{x.documento}</code> · {x.razonSocial || x.ruc || 'Sin nombre'} ({x.fecha}) · S/ {fmt(x.total)}</li>
                ))}
              </ul>
            </div>
          )}
          {res.conDiferencia && res.conDiferencia.length > 0 && (
            <div>
              <strong>Con diferencia de importe ({res.conDiferencia.length})</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 160, overflowY: 'auto' }}>
                {res.conDiferencia.map((x, i) => (
                  <li key={i}><code>{x.documento}</code> · Sistema S/ {fmt(x.totalSistema)} vs SUNAT S/ {fmt(x.totalSunat)} (dif. S/ {fmt(x.diferencia)})</li>
                ))}
              </ul>
            </div>
          )}
          {res.excluidosEnSistema && res.excluidosEnSistema.length > 0 && (
            <div>
              <strong>Excluidos manualmente en nuestro sistema ({res.excluidosEnSistema.length})</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 140, overflowY: 'auto' }}>
                {res.excluidosEnSistema.map((x, i) => (
                  <li key={i}><code>{x.documento}</code> · S/ {fmt(x.total)} · Motivo: {x.motivo || 'Sin motivo'}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="acciones-modal" style={{ marginTop: 14 }}>
        <button type="button" className="boton" onClick={onCerrar}>Cerrar</button>
      </div>
    </Modal>
  );
}

function Excluir({ registro, cantidad, onCerrar, onConfirmar }: { registro: Registro; cantidad: number; onCerrar: () => void; onConfirmar: (motivo: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const motivoValido = motivo.trim().length >= 3;
  return (
    <Modal titulo={cantidad === 1 ? 'Excluir comprobante' : `Excluir ${cantidad} comprobantes`} onCerrar={onCerrar} confirmarDescarte={Boolean(motivo.trim())}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!motivoValido) return;
        setEnviando(true);
        await onConfirmar(motivo.trim());
        setEnviando(false);
      }}>
        <p>{registro === 'COMPRA' ? 'No entrará a la declaración.' : 'La venta no entrará a la declaración.'} Puedes revertirlo cuando quieras.</p>
        <div className="motivos" role="group" aria-label="Motivos frecuentes">
          {MOTIVOS_EXCLUSION[registro].map((m) => {
            const seleccionado = motivo === m;
            return (
              <button
                key={m}
                type="button"
                className={`chip${seleccionado ? ' activo' : ''}`}
                aria-pressed={seleccionado}
                onClick={() => setMotivo(m)}
              >
                {seleccionado && <Icono nombre="check" tamano={14} />} {m}
              </button>
            );
          })}
        </div>
        <Campo etiqueta="Motivo" ayuda="Elige uno de arriba o escribe el tuyo (mínimo 3 caracteres). Queda en la bitácora.">
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} rows={2} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !motivoValido}>{enviando ? 'Excluyendo…' : 'Excluir'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Eliminar({ base, ids, filas, onCerrar, onListo }: { base: string; ids: string[]; filas: Fila[]; onCerrar: () => void; onListo: (mensaje: string) => void }) {
  const [confirmacion, setConfirmacion] = useState('');
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo={ids.length === 1 ? 'Eliminar comprobante' : `Eliminar ${ids.length} comprobantes`} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('POST', `${base}/comprobantes/eliminacion`, { ids, confirmacion }));
        if (r) onListo(r.mensaje);
      }}>
        <Aviso tipo="atencion">
          Se borra{ids.length === 1 ? '' : 'n'} del sistema y no se puede deshacer aquí. Solo queda una línea en la bitácora con el CAR, el RUC, la serie-número y el importe.
          Vuelve{ids.length === 1 ? '' : 'n'} como «Por revisar» si lo{ids.length === 1 ? '' : 's'} traes otra vez de SIRE.
        </Aviso>
        {filas.length > 0 && (
          <ul className="lista-breve">
            {filas.slice(0, 5).map((f) => <li key={f.id} className="mono">{f.serie}-{f.numero} · {f.razonSocial ?? f.nroDoc} · {formatoMoneda(f.sire['Total CP'], f.sire['Moneda'])}</li>)}
            {ids.length > 5 && <li className="texto-suave">y {ids.length - 5} más</li>}
          </ul>
        )}
        <p className="texto-suave">Si el comprobante no corresponde a la empresa, mejor exclúyelo: así se puede revertir.</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Para confirmar, escribe ELIMINAR">
          <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value.toUpperCase())} autoComplete="off" autoFocus />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton boton-peligro" disabled={enviando || confirmacion !== 'ELIMINAR'}>{enviando ? 'Eliminando…' : 'Eliminar'}</button>
        </div>
      </form>
    </Modal>
  );
}

interface Ficha {
  registro: Registro;
  car: string;
  tipoNombre: string | null;
  tipo: string;
  serie: string;
  numero: string;
  fechaEmision: string;
  fechaVencimiento: string | null;
  nroDoc: string;
  razonSocial: string | null;
  rucValido: boolean | null;
  moneda: string;
  tipoCambio: number;
  importeOriginal: number | null;
  esImportacion: boolean;
  tasaIgv: number;
  importes: Record<string, number>;
  docModificado: { tipo: string; serie: string; numero: string } | null;
  referencia: { serie: string; numero: string; total: number } | null;
  estado: EstadoRevision;
  motivoExclusion: string | null;
  decididoPor: string | null;
  decididoEn: string | null;
  alertas: Alerta[];
  filaOrigen: number;
  datosOrigen: Record<string, string>;
  lote: { origen: string; archivo: string | null; fechaHora: string; usuario: string; layout: string };
}

const ETIQUETAS: Array<[string, string, Registro | null]> = [
  ['baseGravada', 'Base imponible gravada', null], ['igv', 'IGV', null],
  ['baseDg', 'Base · destino gravado', 'COMPRA'], ['igvDg', 'IGV · destino gravado', 'COMPRA'],
  ['baseDgng', 'Base · gravado y no gravado', 'COMPRA'], ['igvDgng', 'IGV · gravado y no gravado', 'COMPRA'],
  ['baseDng', 'Base · destino no gravado', 'COMPRA'], ['igvDng', 'IGV · destino no gravado', 'COMPRA'],
  ['valorExportacion', 'Exportación', 'VENTA'], ['exonerado', 'Exonerado', 'VENTA'], ['inafecto', 'Inafecto', 'VENTA'],
  ['noGravado', 'No gravado', null], ['isc', 'ISC', null], ['icbper', 'ICBPER', null], ['otrosTributos', 'Otros tributos y cargos', null],
  ['total', 'Total', null],
];

/** Ficha del comprobante: alertas, decisión, lo que usa el flujo RER y, aparte, la fila completa tal como vino de SIRE. */
function FichaComprobante({ ruta: rutaFicha, editable, registro, botonExcluirRef, onCerrar, onDecidir, onExcluir, onEliminar }: {
  ruta: string; editable: boolean; registro: Registro; botonExcluirRef: React.RefObject<HTMLButtonElement>; onCerrar: () => void;
  onDecidir: (estado: EstadoRevision) => void; onExcluir: () => void; onEliminar: () => void;
}) {
  const [f, setF] = useState<Ficha | null>(null);
  const [seccion, setSeccion] = useState<'resumen' | 'tributos' | 'origen'>('resumen');
  useEffect(() => {
    api<Ficha>('GET', rutaFicha).then(setF).catch(() => onCerrar());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutaFicha]);
  return (
    <aside className="revision-ficha" aria-label="Detalle del comprobante">
      <div className="revision-ficha-cabecera">
        <div><h2>{f ? `${f.serie}-${f.numero}` : 'Comprobante'}</h2>{f && <p>{f.tipoNombre ?? f.tipo}</p>}</div>
        <button type="button" className="boton-icono" onClick={onCerrar} aria-label="Cerrar detalle"><Icono nombre="x" /></button>
      </div>
      {!f ? <Cargando /> : (
        <>
          <div className="revision-ficha-pestanas" role="tablist" aria-label="Detalles del comprobante"
            onKeyDown={(e) => navegarPestanas(e, ['resumen', 'tributos', 'origen'] as const, seccion, setSeccion)}>
            {([['resumen', 'Resumen'], ['tributos', 'Tributos'], ['origen', 'Origen']] as const).map(([idTab, texto]) => (
              <button type="button" role="tab" key={idTab} aria-selected={seccion === idTab} aria-current={seccion === idTab ? 'page' : undefined} onClick={() => setSeccion(idTab)}>{texto}</button>
            ))}
          </div>
          <div hidden={seccion !== 'resumen'}>
          {f.alertas.length > 0 && (
            <ul className="alertas-ficha">
              {f.alertas.map((a) => (
                <li key={a.codigo} className={`alerta-ficha chip-${a.severidad.toLowerCase()}`}>
                  <Icono nombre={ICONO_SEVERIDAD[a.severidad]} />
                  <div>
                    <strong>{a.nombre}</strong> <span className="texto-suave">· {NOMBRE_SEVERIDAD[a.severidad]} · regla v{a.version}</span>
                    <div>{a.mensaje}</div>
                    {a.descripcion && <small className="texto-suave bloque">{a.descripcion}</small>}
                    <small className="bloque" style={{ marginTop: 4 }}>
                      <strong>Qué revisar:</strong> {GUIA_ALERTA[a.codigo] ?? 'Verifica el sustento del comprobante con el cliente antes de decidir si se contabiliza o excluye.'}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
          </div>
          <div className="decision-ficha">
            <div>
              <Insignia estado={f.estado} texto={nombreEstado(f.estado)} />
              {f.motivoExclusion && <span className="motivo"> · {f.motivoExclusion}</span>}
              {f.decididoPor && f.decididoEn && <small className="texto-suave bloque">Decidió {f.decididoPor} el {fechaHora(f.decididoEn)}</small>}
            </div>
            {editable && (
              <div className="botones">
                {f.estado !== 'CONTABILIZADA' && <button type="button" className="boton" onClick={() => onDecidir('CONTABILIZADA')}><Icono nombre="check" tamano={16} /> Contabilizar</button>}
                {f.estado !== 'EXCLUIDA' && <button ref={botonExcluirRef} type="button" className="boton boton-secundario" onClick={onExcluir}><Icono nombre="excluir" tamano={16} /> Excluir</button>}
                {registro === 'COMPRA' && f.estado !== 'POR_REVISAR' && <button type="button" className="boton boton-secundario" onClick={() => onDecidir('POR_REVISAR')}><Icono nombre="deshacer" tamano={16} /> Por revisar</button>}
                <button type="button" className="boton boton-peligro-suave" onClick={onEliminar}><Icono nombre="papelera" tamano={16} /> Eliminar</button>
              </div>
            )}
          </div>
          <div hidden={seccion !== 'resumen'}>
          <dl className="datos">
            <dt>Fecha de emisión</dt><dd>{fecha(f.fechaEmision)}{f.fechaVencimiento && ` · vence ${fecha(f.fechaVencimiento)}`}</dd>
            <dt>{f.registro === 'COMPRA' ? 'Proveedor' : 'Cliente'}</dt>
            <dd>{f.razonSocial ?? '—'} {!sinDocumento(f.nroDoc) && <span className="mono">{f.nroDoc}</span>}{f.rucValido === false && <span className="texto-alerta"> · RUC no válido</span>}</dd>
            {f.moneda !== 'PEN' && <><dt>Moneda</dt><dd>{f.moneda} {soles(f.importeOriginal)} × tipo de cambio {f.tipoCambio} (SIRE)</dd></>}
            {f.esImportacion && <><dt>Importación</dt><dd>Sí ({f.tipo === '50' ? 'DUA' : 'courier'})</dd></>}
            {f.tasaIgv === 10 && <><dt>Tasa de IGV</dt><dd>10 % (restaurantes y hoteles MYPE)</dd></>}
            {f.docModificado && <><dt>Modifica a</dt><dd>{f.docModificado.serie}-{f.docModificado.numero}{f.referencia ? ` (cargado: S/ ${soles(f.referencia.total)})` : ' (no está cargado)'}</dd></>}
          </dl>
          <p className="revision-total"><strong>Total</strong> <strong>S/ {soles(f.importes.total)}</strong></p>
          </div>
          <div hidden={seccion !== 'tributos'}>
          <h3>Importes en soles</h3>
          <table className="tabla tabla-compacta">
            <tbody>
              {ETIQUETAS.filter(([k, , r]) => (r === null || r === f.registro) && (f.importes[k] !== 0 || ['baseGravada', 'igv', 'total'].includes(k))).map(([k, nombre]) => (
                <tr key={k}><td>{nombre}</td><td className="num">{soles(f.importes[k])}</td></tr>
              ))}
            </tbody>
          </table>
          </div>
          <div hidden={seccion !== 'origen'}>
            <p>Datos de SIRE (fila {f.filaOrigen} del {f.lote.origen === 'API' ? 'archivo descargado' : `archivo ${f.lote.archivo}`}, cargado el {fechaHora(f.lote.fechaHora)} por {f.lote.usuario})</p>
            <div className="revision-origen">
            <table className="tabla tabla-compacta">
              <tbody>
                {Object.entries(f.datosOrigen).filter(([, v]) => v !== '').map(([k, v]) => <tr key={k}><td>{etiquetaOrigenSire(k)}</td><td className="mono">{v}</td></tr>)}
              </tbody>
            </table>
            </div>
            <p className="texto-suave">CAR {f.car} · formato {f.lote.layout}</p>
          </div>
        </>
      )}
    </aside>
  );
}
