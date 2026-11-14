import { NOMBRE_REGISTRO, nombrePeriodo, type ColumnaSire, type Registro } from '@rer/compartido';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Aviso, Campo, Cargando, Insignia, Modal, useEnvio } from '../componentes/ui';
import { fecha, fechaHora } from '../formato';
import { useSesion } from '../sesion';

const ESTADO_REVISION: Record<string, string> = { POR_REVISAR: 'Por revisar', CONTABILIZADA: 'Contabilizada', EXCLUIDA: 'Excluida' };
const COLOR_REVISION: Record<string, string> = { POR_REVISAR: 'PROCESADO_CON_OBSERVACIONES', CONTABILIZADA: 'VALIDADO', EXCLUIDA: 'INACTIVO' };
const soles = (n: number | null | undefined) => (n ?? 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  mensaje: string | null;
  archivoRepetido: { fechaHora: string; usuario: string } | null;
  totales: { base: number; igv: number; total: number } | null;
}

/** A11 y A12 en la ficha de la empresa: obtener y ver los comprobantes del mes elegido. */
export function ComprobantesDelMes({ clienteId, anioMes, editable, conCredencial }: { clienteId: string; anioMes: string; editable: boolean; conCredencial: boolean }) {
  const { puede } = useSesion();
  const base = `/empresas/${clienteId}/periodos/${anioMes}`;
  const [resumen, setResumen] = useState<Record<Registro, ResumenEstado[]> | null>(null);
  const [importar, setImportar] = useState<Registro | null>(null);
  const [previa, setPrevia] = useState<Lote | null>(null);
  const [descarga, setDescarga] = useState<{ registro: Registro; lote: Lote | null; error: string | null } | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const reloj = useRef<number>();

  const cargar = useCallback(async () => {
    const [c, v] = await Promise.all((['COMPRA', 'VENTA'] as const).map((r) => api<{ resumen: ResumenEstado[] }>('GET', `${base}/comprobantes?registro=${r}&porPagina=1`)));
    setResumen({ COMPRA: c.resumen, VENTA: v.resumen });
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
    setMensaje(null);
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
    if (texto) setMensaje(texto);
    void cargar();
  };

  return (
    <section className="tarjeta tarjeta-ancha">
      <h2>Comprobantes de {nombrePeriodo(anioMes)}</h2>
      {mensaje && <Aviso tipo="exito">{mensaje}</Aviso>}
      {!editable && <p className="texto-suave">El mes ya fue enviado a revisión o validado: no se pueden cargar comprobantes.</p>}
      {!resumen ? <Cargando /> : (
        <div className="registros">
          {(['COMPRA', 'VENTA'] as const).map((r) => {
            const filas = resumen[r];
            const total = filas.reduce((s, f) => s + f.cantidad, 0);
            return (
              <div key={r} className="registro">
                <h3>{NOMBRE_REGISTRO[r]}</h3>
                {total === 0 ? <p className="texto-suave">Todavía no hay comprobantes.</p> : (
                  <ul className="conteos">
                    {filas.map((f) => (
                      <li key={f.estado}><Insignia estado={COLOR_REVISION[f.estado]} texto={ESTADO_REVISION[f.estado]} /> {f.cantidad} · S/ {soles(f.total)}</li>
                    ))}
                  </ul>
                )}
                <div className="botones">
                  {editable && puede('datos.obtener') && (
                    <>
                      <button type="button" className="boton" disabled={!conCredencial || descarga?.registro === r && !descarga.error}
                        title={conCredencial ? undefined : 'La empresa no tiene credenciales SIRE'} onClick={() => pedirDescarga(r)}>Descargar de SIRE</button>
                      <button type="button" className="boton boton-secundario" onClick={() => setImportar(r)}>Importar archivo</button>
                    </>
                  )}
                  {total > 0 && <Link className="boton boton-secundario" to={`/empresas/${clienteId}/comprobantes/${r === 'COMPRA' ? 'compras' : 'ventas'}`}>Ver comprobantes</Link>}
                </div>
                {descarga?.registro === r && (
                  descarga.error
                    ? <Aviso tipo="error">{descarga.error} <button type="button" className="enlace" onClick={() => { setDescarga(null); setImportar(r); }}>Importar el archivo</button></Aviso>
                    : <Aviso tipo="info">{descarga.lote?.mensaje ?? 'Pidiendo el archivo a SUNAT…'}</Aviso>
                )}
              </div>
            );
          })}
        </div>
      )}
      {importar && <ImportarArchivo base={base} registro={importar} onCerrar={() => setImportar(null)} onPrevia={(l) => { setImportar(null); setPrevia(l); }} />}
      {previa && <Previa base={base} lote={previa} onCerrar={() => terminar()} onListo={terminar} />}
    </section>
  );
}

function ImportarArchivo({ base, registro, onCerrar, onPrevia }: { base: string; registro: Registro; onCerrar: () => void; onPrevia: (l: Lote) => void }) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo={`Importar ${NOMBRE_REGISTRO[registro].toLowerCase()}`} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!archivo) return;
        const datos = new FormData();
        datos.append('registro', registro);
        datos.append('archivo', archivo);
        const r = await enviar(() => api<Lote>('POST', `${base}/importaciones`, datos));
        if (r) onPrevia(r);
      }}>
        <p className="texto-suave">Usa el archivo de la propuesta que se descarga en SUNAT (SIRE): .txt, .csv o .zip, hasta 10 MB. Antes de cambiar algo verás un resumen.</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Archivo">
          <input type="file" accept=".txt,.csv,.zip" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !archivo}>{enviando ? 'Leyendo…' : 'Ver resumen'}</button>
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
    <Modal titulo={`Resumen antes de aplicar · ${NOMBRE_REGISTRO[lote.registro]}`} onCerrar={onCerrar} ancho={720}>
      <p className="texto-suave">{lote.origen === 'API' ? 'Descargado de SIRE' : `Archivo ${lote.nombreArchivo}`} · {lote.filasLeidas} filas leídas</p>
      {lote.archivoRepetido && (
        <Aviso tipo="atencion">Este mismo archivo ya se cargó el {fechaHora(lote.archivoRepetido.fechaHora)} por {lote.archivoRepetido.usuario}. ¿Quieres aplicarlo otra vez?</Aviso>
      )}
      {error && <Aviso tipo="error">{error.message}</Aviso>}
      <div className="cifras">
        <div><strong>{lote.nuevos}</strong><span>nuevos</span><small>{lote.registro === 'COMPRA' ? 'llegan «Por revisar»' : 'llegan «Contabilizada»'}</small></div>
        <div><strong>{lote.seMantienen}</strong><span>se mantienen</span><small>conservan su estado</small></div>
        <div><strong>{lote.excluidosSire}</strong><span>ya no están en SIRE</span><small>pasan a «Excluido en SIRE»</small></div>
        <div><strong>{lote.filasRechazadas}</strong><span>filas con error</span><small>no se cargan</small></div>
      </div>
      {lote.totales && <p>Total del archivo: base S/ {soles(lote.totales.base)} · IGV S/ {soles(lote.totales.igv)} · total S/ {soles(lote.totales.total)}</p>}
      {lote.errores.length > 0 && (
        <details open>
          <summary>Reporte de errores ({lote.filasRechazadas})</summary>
          <table className="tabla tabla-compacta">
            <thead><tr><th>Fila</th><th>Motivo</th></tr></thead>
            <tbody>{lote.errores.map((e) => <tr key={e.fila}><td>{e.fila}</td><td>{e.mensaje}</td></tr>)}</tbody>
          </table>
        </details>
      )}
      <div className="acciones-modal">
        <button type="button" className="boton boton-secundario" disabled={enviando} onClick={cancelar}>Cancelar carga</button>
        <button type="button" className="boton" disabled={enviando} onClick={async () => {
          const r = await enviar(() => api<Lote>('POST', `${base}/importaciones/${lote.loteId}/aplicacion`));
          if (r) onListo(`Listo: ${r.nuevos} nuevos, ${r.seMantienen} se mantienen y ${r.excluidosSire} pasaron a «Excluido en SIRE».`);
        }}>Aplicar</button>
      </div>
    </Modal>
  );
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
  estado: string;
  motivoExclusion: string | null;
  origen: 'ARCHIVO' | 'API';
  sire: Record<string, string>;
}

interface Lista {
  totalFilas: number;
  filas: Fila[];
  resumen: ResumenEstado[];
  columnas: ColumnaSire[];
  totales: { cantidad: number; importes: Record<string, number> };
}

const ORIGEN: Record<Fila['origen'], string> = { ARCHIVO: 'Archivo de SIRE', API: 'API de SIRE' };
const sinDocumento = (nro: string) => ['0', '-', ''].includes(nro ?? '');

function etiquetaTotales(estado: string, cantidad: number) {
  const n = `${cantidad} ${cantidad === 1 ? 'comprobante' : 'comprobantes'}`;
  if (estado === '') return `Total en soles · ${n}, sin excluidos`;
  if (estado === 'EXCLUIDA') return `Total en soles · ${n} (informativo, no se declara)`;
  return `Total en soles · ${n}`;
}

/**
 * Lista de los comprobantes del mes con la vista resumida de SISCONT: tipo, documento y tercero fijos a la
 * izquierda, las columnas de SIRE tal como vienen y el tramo tributario siempre visible, con su fila de totales.
 */
export function ListaComprobantes() {
  const { id, registro: ruta } = useParams();
  const registro: Registro = ruta === 'ventas' ? 'VENTA' : 'COMPRA';
  const { periodo } = useSesion();
  const [estado, setEstado] = useState('');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Lista | null>(null);
  const [detalle, setDetalle] = useState<string | null>(null);
  const POR_PAGINA = 50;

  useEffect(() => {
    setDatos(null);
    const q = new URLSearchParams({ registro, pagina: String(pagina), porPagina: String(POR_PAGINA) });
    if (estado) q.set('estado', estado);
    api<Lista>('GET', `/empresas/${id}/periodos/${periodo}/comprobantes?${q}`)
      .then(setDatos)
      .catch(() => setDatos({ totalFilas: 0, filas: [], resumen: [], columnas: [], totales: { cantidad: 0, importes: {} } }));
  }, [id, periodo, registro, estado, pagina]);

  const paginas = datos ? Math.max(1, Math.ceil(datos.totalFilas / POR_PAGINA)) : 1;
  const tercero = registro === 'COMPRA' ? 'Proveedor' : 'Cliente';
  return (
    <>
      <Link to={`/empresas/${id}`} className="enlace">← Ficha de la empresa</Link>
      <div className="encabezado">
        <div>
          <h1>{NOMBRE_REGISTRO[registro]} · {nombrePeriodo(periodo)}</h1>
          <p className="texto-suave">Vista resumida. Los importes van como los trae SIRE; los totales están en soles, con el tipo de cambio de SIRE.</p>
        </div>
      </div>
      <div className="filtros">
        <div className="pestanas" role="tablist">
          {['', 'POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA'].map((e) => (
            <button key={e} type="button" role="tab" aria-selected={estado === e} onClick={() => { setEstado(e); setPagina(1); }}>
              {e ? ESTADO_REVISION[e] : 'Todos'}{datos && e ? ` (${datos.resumen.find((r) => r.estado === e)?.cantidad ?? 0})` : ''}
            </button>
          ))}
        </div>
      </div>
      {!datos ? <Cargando /> : datos.filas.length === 0 ? <p className="vacio">No hay comprobantes con ese filtro.</p> : (
        <>
          <div className="tabla-contenedor">
            <table className="tabla tabla-sire">
              <thead>
                <tr>
                  <th className="fija fija-n">#</th>
                  <th className="fija fija-tipo">Tipo de documento</th>
                  <th className="fija fija-doc">Documento</th>
                  <th className="fija fija-tercero">{tercero}</th>
                  <th>Estado</th>
                  <th>Origen</th>
                  {datos.columnas.map((c) => <th key={c.clave} className={c.importe ? 'num' : undefined}>{c.nombre}</th>)}
                </tr>
              </thead>
              <tbody>
                {datos.filas.map((f, i) => (
                  <tr key={f.id} className="fila-clic" onClick={() => setDetalle(f.id)}>
                    <td className="fija fija-n num texto-suave">{(pagina - 1) * POR_PAGINA + i + 1}</td>
                    <td className="fija fija-tipo">
                      <strong className="mono">{f.tipo}</strong>{f.tasaIgv === 10 && <span className="etiqueta-yo" title="IGV reducido de 10 %">IGV 10 %</span>}
                      {f.tipoNombre && <small className="texto-suave bloque" title={f.tipoNombre}>{f.tipoNombre}</small>}
                    </td>
                    <td className="fija fija-doc mono"><span className="bloque">{f.serie}</span><span className="bloque">{f.numero}</span></td>
                    <td className="fija fija-tercero">
                      {!sinDocumento(f.nroDoc) && <span className="bloque mono">{f.nroDoc}{f.rucValido === false && <small className="texto-alerta"> · RUC no válido</small>}</span>}
                      <span className="bloque recorte" title={f.razonSocial ?? undefined}>{f.razonSocial || 'Sin identificar'}</span>
                    </td>
                    <td><Insignia estado={COLOR_REVISION[f.estado]} texto={ESTADO_REVISION[f.estado]} />{f.motivoExclusion && <div className="motivo">{f.motivoExclusion}</div>}</td>
                    <td className="nowrap">{ORIGEN[f.origen]}</td>
                    {datos.columnas.map((c) => (
                      <td key={c.clave} className={c.importe ? 'num' : 'nowrap'}>{c.importe ? soles(Number(f.sire[c.clave] || 0)) : f.sire[c.clave]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} className="fija fija-pie">{etiquetaTotales(estado, datos.totales.cantidad)}</td>
                  <td />
                  <td />
                  {datos.columnas.map((c) => (
                    <td key={c.clave} className="num">{c.clave in datos.totales.importes ? soles(datos.totales.importes[c.clave]) : ''}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          {detalle && <FichaComprobante ruta={`/empresas/${id}/periodos/${periodo}/comprobantes/${detalle}`} onCerrar={() => setDetalle(null)} />}
          <div className="paginacion">
            <button type="button" className="boton boton-secundario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
            <span>Página {pagina} de {paginas} · {datos.totalFilas} comprobantes</span>
            <button type="button" className="boton boton-secundario" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
          </div>
        </>
      )}
    </>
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
  estado: string;
  motivoExclusion: string | null;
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

/** Ficha del comprobante: lo que usa el flujo RER y, aparte, la fila completa tal como vino de SIRE. */
function FichaComprobante({ ruta, onCerrar }: { ruta: string; onCerrar: () => void }) {
  const [f, setF] = useState<Ficha | null>(null);
  useEffect(() => {
    api<Ficha>('GET', ruta).then(setF).catch(() => onCerrar());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruta]);
  return (
    <Modal titulo={f ? `${f.tipoNombre ?? f.tipo} ${f.serie}-${f.numero}` : 'Comprobante'} onCerrar={onCerrar} ancho={760}>
      {!f ? <Cargando /> : (
        <>
          <dl className="datos">
            <dt>Fecha de emisión</dt><dd>{fecha(f.fechaEmision)}{f.fechaVencimiento && ` · vence ${fecha(f.fechaVencimiento)}`}</dd>
            <dt>{f.registro === 'COMPRA' ? 'Proveedor' : 'Cliente'}</dt>
            <dd>{f.razonSocial ?? '—'} {!['0', '-', ''].includes(f.nroDoc ?? '') && <span className="mono">{f.nroDoc}</span>}{f.rucValido === false && <span className="texto-alerta"> · RUC no válido</span>}</dd>
            <dt>Estado</dt><dd><Insignia estado={COLOR_REVISION[f.estado]} texto={ESTADO_REVISION[f.estado]} />{f.motivoExclusion && ` · ${f.motivoExclusion}`}</dd>
            {f.moneda !== 'PEN' && <><dt>Moneda</dt><dd>{f.moneda} {soles(f.importeOriginal)} × tipo de cambio {f.tipoCambio} (SIRE)</dd></>}
            {f.esImportacion && <><dt>Importación</dt><dd>Sí ({f.tipo === '50' ? 'DUA' : 'courier'})</dd></>}
            {f.tasaIgv === 10 && <><dt>Tasa de IGV</dt><dd>10 % (restaurantes y hoteles MYPE)</dd></>}
            {f.docModificado && <><dt>Modifica a</dt><dd>{f.docModificado.serie}-{f.docModificado.numero}{f.referencia ? ` (cargado: S/ ${soles(f.referencia.total)})` : ' (no está cargado)'}</dd></>}
          </dl>
          <h3>Importes en soles</h3>
          <table className="tabla tabla-compacta">
            <tbody>
              {ETIQUETAS.filter(([k, , r]) => (r === null || r === f.registro) && (f.importes[k] !== 0 || ['baseGravada', 'igv', 'total'].includes(k))).map(([k, nombre]) => (
                <tr key={k}><td>{nombre}</td><td className="num">{soles(f.importes[k])}</td></tr>
              ))}
            </tbody>
          </table>
          <details>
            <summary>Datos de SIRE (fila {f.filaOrigen} del {f.lote.origen === 'API' ? 'archivo descargado' : `archivo ${f.lote.archivo}`}, cargado el {fechaHora(f.lote.fechaHora)} por {f.lote.usuario})</summary>
            <table className="tabla tabla-compacta">
              <tbody>
                {Object.entries(f.datosOrigen).filter(([, v]) => v !== '').map(([k, v]) => <tr key={k}><td>{k}</td><td className="mono">{v}</td></tr>)}
              </tbody>
            </table>
            <p className="texto-suave">CAR {f.car} · formato {f.lote.layout}</p>
          </details>
        </>
      )}
    </Modal>
  );
}
