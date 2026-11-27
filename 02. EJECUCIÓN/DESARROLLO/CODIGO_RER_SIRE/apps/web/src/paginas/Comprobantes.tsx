import {
  MOTIVOS_EXCLUSION, NOMBRE_ESTADO_REVISION, NOMBRE_REGISTRO, NOMBRE_SEVERIDAD, nombrePeriodo,
  type ColumnaSire, type EstadoRevision, type Registro, type Severidad,
} from '@rer/compartido';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, descargar, ErrorApi } from '../api';
import { useAvisos } from '../componentes/avisos';
import { Icono } from '../componentes/iconos';
import { Aviso, Ayuda, Campo, Cargando, Insignia, Migas, Modal, useEnvio, Vacio } from '../componentes/ui';
import { fecha, fechaHora } from '../formato';
import { useSesion } from '../sesion';
import './comprobantes-vista.css';

const soles = (n: number | null | undefined) => (n ?? 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
const ESTADOS_EDITABLES = ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'];

/** ¿Se puede decidir en este mes? Igual que la API: en preparación, o en revisión solo el contador. */
export function mesEditable(estadoMes: string | undefined, puedeValidar: boolean) {
  return !!estadoMes && (ESTADOS_EDITABLES.includes(estadoMes) || (estadoMes === 'EN_REVISION_HUMANA' && puedeValidar));
}

/** A11 a A14 en la ficha de la empresa: obtener los comprobantes del mes y ver cuánto falta revisar. */
export function ComprobantesDelMes({ clienteId, anioMes, editable, conCredencial }: { clienteId: string; anioMes: string; editable: boolean; conCredencial: boolean }) {
  const { puede } = useSesion();
  const avisar = useAvisos();
  const base = `/empresas/${clienteId}/periodos/${anioMes}`;
  const [resumen, setResumen] = useState<Record<Registro, { estados: ResumenEstado[]; conAlertas: number }> | null>(null);
  const [importar, setImportar] = useState<Registro | null>(null);
  const [previa, setPrevia] = useState<Lote | null>(null);
  const [descarga, setDescarga] = useState<{ registro: Registro; lote: Lote | null; error: string | null } | null>(null);
  const reloj = useRef<number>();

  const cargar = useCallback(async () => {
    const [c, v] = await Promise.all((['COMPRA', 'VENTA'] as const).map((r) =>
      api<{ resumen: ResumenEstado[]; totalFilas: number }>('GET', `${base}/comprobantes?registro=${r}&porPagina=1&alerta=TODAS`)));
    setResumen({ COMPRA: { estados: c.resumen, conAlertas: c.totalFilas }, VENTA: { estados: v.resumen, conAlertas: v.totalFilas } });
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

  return (
    <section className="tarjeta tarjeta-ancha">
      <h2>Comprobantes de {nombrePeriodo(anioMes)}</h2>
      {!editable && <p className="texto-suave">El mes ya fue enviado a revisión o validado: no se pueden cargar comprobantes.</p>}
      {!resumen ? <Cargando /> : (
        <div className="registros">
          {(['COMPRA', 'VENTA'] as const).map((r) => {
            const { estados, conAlertas } = resumen[r];
            const total = estados.reduce((s, f) => s + f.cantidad, 0);
            const porRevisar = estados.find((f) => f.estado === 'POR_REVISAR')?.cantidad ?? 0;
            const avance = total ? Math.round(((total - porRevisar) / total) * 100) : 0;
            return (
              <div key={r} className="registro">
                <h3>{NOMBRE_REGISTRO[r]}</h3>
                {total === 0 ? <p className="texto-suave">Todavía no hay comprobantes. Tráelos de SIRE o importa el archivo de la propuesta.</p> : (
                  <>
                    <div className="avance" role="img" aria-label={`${avance} % decididos`}>
                      <div className="avance-barra"><span style={{ width: `${avance}%` }} /></div>
                      <small>{total - porRevisar} de {total} decididos{porRevisar > 0 ? ` · faltan ${porRevisar}` : ''}</small>
                    </div>
                    <ul className="conteos">
                      {estados.map((f) => (
                        <li key={f.estado}>
                          <Link to={`/empresas/${clienteId}/comprobantes/${ruta(r)}?estado=${f.estado}`} className="conteo">
                            <Insignia estado={f.estado} texto={nombreEstado(f.estado)} /> <span>{f.cantidad}</span> <span className="texto-suave">S/ {soles(f.total)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                    {conAlertas > 0 && (
                      <Link className="enlace-alerta" to={`/empresas/${clienteId}/comprobantes/${ruta(r)}?alerta=TODAS`}>
                        <Icono nombre="alerta" tamano={16} /> {conAlertas} {conAlertas === 1 ? 'comprobante con alertas' : 'comprobantes con alertas'}
                      </Link>
                    )}
                  </>
                )}
                <div className="botones">
                  {total > 0 && <Link className="boton" to={`/empresas/${clienteId}/comprobantes/${ruta(r)}`}>Revisar {r === 'COMPRA' ? 'compras' : 'ventas'}</Link>}
                  {editable && puede('datos.obtener') && (
                    <>
                      <button type="button" className="boton boton-secundario" disabled={!conCredencial || (descarga?.registro === r && !descarga.error)}
                        title={conCredencial ? undefined : 'La empresa no tiene credenciales SIRE: importa el archivo'} onClick={() => pedirDescarga(r)}>
                        <Icono nombre="nube" tamano={16} /> Descargar de SIRE
                      </button>
                      <button type="button" className="boton boton-secundario" onClick={() => setImportar(r)}><Icono nombre="subir" tamano={16} /> Importar archivo</button>
                    </>
                  )}
                </div>
                {descarga?.registro === r && (
                  descarga.error
                    ? <Aviso tipo="error">{descarga.error} <button type="button" className="enlace" onClick={() => { setDescarga(null); setImportar(r); }}>Importar el archivo</button></Aviso>
                    : <Aviso tipo="info"><span className="girando" aria-hidden="true" /> {descarga.lote?.mensaje ?? 'Pidiendo el archivo a SUNAT…'}</Aviso>
                )}
              </div>
            );
          })}
        </div>
      )}
      {resumen && resumen.COMPRA.estados.length + resumen.VENTA.estados.length > 0 && (
        <div className="botones">
          <Link className="boton boton-secundario" to={`/empresas/${clienteId}/liquidacion`}><Icono nombre="calculadora" tamano={16} /> Ver liquidación del FV 621</Link>
        </div>
      )}
      {importar && <ImportarArchivo base={base} registro={importar} onCerrar={() => setImportar(null)} onPrevia={(l) => { setImportar(null); setPrevia(l); }} />}
      {previa && <Previa base={base} lote={previa} onCerrar={() => terminar()} onListo={terminar} />}
    </section>
  );
}

function ImportarArchivo({ base, registro, onCerrar, onPrevia }: { base: string; registro: Registro; onCerrar: () => void; onPrevia: (l: Lote) => void }) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [encima, setEncima] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const entrada = useRef<HTMLInputElement>(null);
  const grande = archivo && archivo.size > 10 * 1024 * 1024;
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
        <p className="texto-suave">Usa el archivo de la propuesta que se descarga en SUNAT (SIRE): .txt, .csv o .zip, hasta 10 MB. También se acepta si lo abriste y guardaste en Excel. Antes de cambiar algo verás un resumen.</p>
        <Aviso tipo="info">Sube el archivo completo, sin borrar filas ni cambiar datos. Para quitar un comprobante usa <b>Excluir</b> dentro del sistema: las filas que faltan pasan a «Excluido en SIRE» y las que se modificaron no se cargan.</Aviso>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <div className={`zona-archivo${encima ? ' encima' : ''}${archivo ? ' con-archivo' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => { e.preventDefault(); setEncima(false); setArchivo(e.dataTransfer.files?.[0] ?? null); }}>
          <Icono nombre="subir" tamano={28} />
          {archivo ? (
            <span><strong>{archivo.name}</strong> · {(archivo.size / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} KB</span>
          ) : <span>Arrastra el archivo aquí o</span>}
          <button type="button" className="boton boton-secundario" onClick={() => entrada.current?.click()}>{archivo ? 'Elegir otro' : 'Elegir archivo'}</button>
          <input ref={entrada} type="file" accept=".txt,.csv,.zip" className="oculto" aria-label="Archivo de SIRE" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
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
      <p className="texto-suave">Al aplicar, las reglas revisan el mes y dejan alertas; ningún comprobante cambia de estado por una alerta.</p>
      <div className="acciones-modal">
        <button type="button" className="boton boton-secundario" disabled={enviando} onClick={cancelar}>Cancelar carga</button>
        <button type="button" className="boton" disabled={enviando} onClick={async () => {
          const r = await enviar(() => api<Lote>('POST', `${base}/importaciones/${lote.loteId}/aplicacion`));
          if (r) onListo(`Listo: ${r.nuevos} nuevos, ${r.seMantienen} se mantienen y ${r.excluidosSire} pasaron a «Excluido en SIRE».`);
        }}>{enviando ? 'Aplicando…' : 'Aplicar'}</button>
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

type Dialogo = { tipo: 'excluir'; ids: string[] } | { tipo: 'eliminar'; ids: string[] };

/**
 * A14 · Lista del mes con la vista resumida de SISCONT y la revisión: alertas de las reglas junto a cada
 * comprobante, filtros, búsqueda y decisiones individuales o masivas con «Deshacer».
 */
export function ListaComprobantes() {
  const { id, registro: rutaRegistro } = useParams();
  const registro: Registro = rutaRegistro === 'ventas' ? 'VENTA' : 'COMPRA';
  const { periodo, puede } = useSesion();
  const avisar = useAvisos();
  const [parametros, setParametros] = useSearchParams();
  const estado = parametros.get('estado') ?? '';
  const alerta = parametros.get('alerta') ?? '';
  const [buscar, setBuscar] = useState(parametros.get('buscar') ?? '');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Lista | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [empresa, setEmpresa] = useState<{ razonSocial: string; estado: string } | null>(null);
  const [estadoMes, setEstadoMes] = useState<string | undefined>(undefined);
  const [detalle, setDetalle] = useState<string | null>(null);
  const [vistaCompleta, setVistaCompleta] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const busqueda = useRef<HTMLInputElement>(null);
  const POR_PAGINA = 6;
  const base = `/empresas/${id}/periodos/${periodo}`;
  const editable = puede('comprobantes.decidir') && empresa?.estado === 'ACTIVO' && mesEditable(estadoMes, puede('periodo.validar'));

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
    const q = new URLSearchParams({ registro, pagina: String(pagina), porPagina: String(POR_PAGINA) });
    if (estado) q.set('estado', estado);
    if (alerta) q.set('alerta', alerta);
    if (buscar.trim()) q.set('buscar', buscar.trim());
    try {
      setDatos(await api<Lista>('GET', `${base}/comprobantes?${q}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [base, registro, estado, alerta, buscar, pagina]);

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
        setDetalle(null);
      } else if (e.key === 'Escape' && !dialogo && seleccion.size > 0) {
        setSeleccion(new Set());
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [dialogo, detalle, seleccion.size]);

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
  const paginas = datos ? Math.max(1, Math.ceil(datos.totalFilas / POR_PAGINA)) : 1;
  const tercero = registro === 'COMPRA' ? 'Proveedor' : 'Cliente';
  const conteo = (e: string) => datos?.resumen.find((r) => r.estado === e)?.cantidad ?? 0;
  const totalMes = datos?.resumen.reduce((s, r) => s + r.cantidad, 0) ?? 0;
  const filasPorId = useMemo(() => new Map(filas.map((f) => [f.id, f])), [filas]);

  return (
    <div className="revision-pagina">
      <Migas pasos={[
        { texto: puede('cartera.asignar') ? 'Empresas' : 'Mis empresas', a: '/empresas' },
        { texto: empresa?.razonSocial ?? '…', a: `/empresas/${id}` },
        { texto: `${NOMBRE_REGISTRO[registro]} · ${nombrePeriodo(periodo)}` },
      ]} />
      <div className="encabezado">
        <div>
          <h1>{NOMBRE_REGISTRO[registro]} · {nombrePeriodo(periodo)}</h1>
          <p className="texto-suave">
            {registro === 'COMPRA'
              ? 'Decide con el cliente qué compras se contabilizan. Las alertas avisan; la decisión es tuya.'
              : 'Las ventas llegan para contabilizar. Desmarca solo las que no son de la empresa.'}
            <Ayuda titulo="Cómo se revisa">
              <span><b>Por revisar</b>: todavía nadie decidió. <b>Contabilizada</b>: entra a la declaración. <b>Excluida</b>: no entra; el motivo es obligatorio y se puede revertir.</span>
              <span><b>Eliminar</b> borra el comprobante; vuelve si lo traes otra vez de SIRE. Si no corresponde a la empresa, mejor exclúyelo.</span>
              <span>Alertas: <b>Crítica</b> y <b>Alta</b> conviene revisarlas antes de decidir; <b>Media</b> es un aviso; <b>Informativa</b> solo da contexto.</span>
            </Ayuda>
          </p>
        </div>
        <div className="botones">
          <Link className="boton boton-secundario" to={`/empresas/${id}/comprobantes/${registro === 'COMPRA' ? 'ventas' : 'compras'}`}>Ir a {registro === 'COMPRA' ? 'ventas' : 'compras'}</Link>
          {puede('comprobantes.exportar') && totalMes > 0 && (
            <button type="button" className="boton boton-secundario" disabled={exportando} onClick={async () => {
              setExportando(true);
              const lista = estado ? ({ POR_REVISAR: 'por_revisar', CONTABILIZADA: 'contabilizadas', EXCLUIDA: 'excluidas' } as Record<string, string>)[estado] : 'todas';
              try {
                await descargar(`${base}/exportacion?registro=${registro}${estado ? `&estado=${estado}` : ''}`, `${registro === 'COMPRA' ? 'Compras' : 'Ventas'}_${lista}_${periodo}.xlsx`);
                avisar({ tipo: 'exito', texto: 'Se descargó el Excel.' });
              } catch (e) {
                avisar({ tipo: 'error', texto: (e as Error).message });
              } finally {
                setExportando(false);
              }
            }}><Icono nombre="descargar" tamano={16} /> {exportando ? 'Preparando…' : `Exportar a Excel${estado ? ` (${nombreEstado(estado).toLowerCase()})` : ''}`}</button>
          )}
          <Link className="boton boton-secundario" to={`/empresas/${id}/liquidacion`}><Icono nombre="calculadora" tamano={16} /> Liquidación</Link>
          {editable && (
            <button type="button" className="boton boton-secundario" disabled={trabajando} onClick={async () => {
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

      {estadoMes !== undefined && !editable && puede('comprobantes.decidir') && estadoMes !== '' && (
        <Aviso tipo="info">{estadoMes === 'EN_REVISION_HUMANA' ? 'El mes está en revisión del contador: solo él puede cambiar comprobantes.' : 'El mes ya fue validado o declarado: los comprobantes son de solo lectura.'}</Aviso>
      )}

      <div className="filtros">
        <div className="pestanas" role="tablist" aria-label="Estado">
          {['', 'POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA'].map((e) => (
            <button key={e} type="button" role="tab" aria-selected={estado === e} onClick={() => fijar('estado', e)}>
              {e ? nombreEstado(e) : 'Todos'} <span className="contador">{datos ? (e ? conteo(e) : totalMes) : '·'}</span>
            </button>
          ))}
        </div>
        <label className="buscador">
          <Icono nombre="buscar" tamano={16} />
          <input ref={busqueda} type="search" placeholder="Buscar serie-número, RUC o nombre" value={buscar} aria-label="Buscar comprobante"
            onChange={(e) => { setBuscar(e.target.value); setPagina(1); }} />
          <kbd aria-hidden="true">/</kbd>
        </label>
        <select value={alerta} onChange={(e) => fijar('alerta', e.target.value)} aria-label="Filtrar por alerta" className="filtro-alerta">
          <option value="">Todas, con o sin alertas</option>
          <option value="TODAS">Solo con alertas por revisar</option>
          {(['CRITICA', 'ALTA', 'MEDIA', 'INFO'] as const).map((s) => <option key={s} value={s}>Alertas de severidad {NOMBRE_SEVERIDAD[s].toLowerCase()}</option>)}
          {datos?.alertas.map((a) => <option key={a.codigo} value={a.codigo}>{a.nombre} ({a.cantidad})</option>)}
        </select>
        <button type="button" className="boton boton-secundario" aria-pressed={vistaCompleta} onClick={() => setVistaCompleta(!vistaCompleta)}>
          {vistaCompleta ? 'Vista resumida' : 'Ver tabla tributaria'}
        </button>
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

      {error && <Aviso tipo="error">{error}</Aviso>}
      {!datos ? <Cargando /> : datos.filas.length === 0 ? (
        totalMes === 0
          ? <Vacio titulo="Todavía no hay comprobantes este mes">Vuelve a la ficha de la empresa para traerlos de SIRE o importar el archivo. <Link to={`/empresas/${id}`}>Ir a la ficha</Link></Vacio>
          : <Vacio icono="buscar" titulo="Ningún comprobante coincide con el filtro">
              <button type="button" className="enlace" onClick={() => { setBuscar(''); setParametros(new URLSearchParams(), { replace: true }); }}>Quitar filtros</button>
            </Vacio>
      ) : (
        <>
          {editable && seleccion.size === 0 && registro === 'VENTA' && conteo('POR_REVISAR') > 0 && (
            <Aviso tipo="info">Hay {conteo('POR_REVISAR')} ventas por revisar. Marca la casilla de la cabecera y pulsa «Contabilizar» para hacerlo en un paso.</Aviso>
          )}
          <div className="revision-distribucion">
          <div className="revision-listado">
          {!vistaCompleta ? (
            <div className="tabla-contenedor revision-tabla">
              <table className="tabla">
                <caption className="oculto">{NOMBRE_REGISTRO[registro]} de {nombrePeriodo(periodo)}</caption>
                <thead><tr>
                  <th>{editable && <input type="checkbox" checked={todaLaPagina} onChange={alternarPagina} aria-label="Marcar todos los de esta página" />}</th>
                  <th>Documento</th><th>{tercero}</th><th>Total</th><th>Alertas</th><th>Estado</th>
                </tr></thead>
                <tbody>{filas.map((f) => (
                  <tr key={f.id} className={detalle === f.id ? 'revision-fila-activa' : ''}>
                    <td>{editable && <input type="checkbox" checked={seleccion.has(f.id)} onChange={() => alternar(f.id)} aria-label={`Marcar ${f.serie}-${f.numero}`} />}</td>
                    <td><button type="button" className="revision-documento" onClick={() => setDetalle(f.id)} aria-label={`Ver comprobante ${f.serie}-${f.numero}`}>
                      <strong>{f.serie}-{f.numero}</strong><small>{f.tipoNombre ?? f.tipo}</small>
                      {f.modifica && <small className={f.modifica.enSistema ? 'revision-secundario' : 'texto-alerta'}>Modifica a {f.modifica.documento}{!f.modifica.enSistema && ' (no está cargado)'}</small>}
                    </button></td>
                    <td><strong>{f.razonSocial || 'Sin identificar'}</strong>{!sinDocumento(f.nroDoc) && <small className="revision-secundario">RUC {f.nroDoc}</small>}</td>
                    <td className="nowrap">{f.sire['Moneda'] || 'PEN'} {f.sire['Total CP'] || '0.00'}</td>
                    <td><ChipsAlertas alertas={f.alertas} compacto /></td>
                    <td><Insignia estado={f.estado} texto={nombreEstado(f.estado)} />{f.motivoExclusion && <div className="motivo">{f.motivoExclusion}</div>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div className="tabla-contenedor">
            <table className="tabla tabla-sire">
              <caption className="oculto">{NOMBRE_REGISTRO[registro]} de {nombrePeriodo(periodo)}</caption>
              <thead>
                <tr>
                  <th className="fija fija-n">#</th>
                  <th className="fija fija-sel">
                    {editable && <input type="checkbox" checked={todaLaPagina} onChange={alternarPagina} aria-label="Marcar todos los de esta página" />}
                  </th>
                  <th className="fija fija-tipo">Tipo de documento</th>
                  <th className="fija fija-doc">Documento</th>
                  <th className="fija fija-tercero">{tercero}</th>
                  <th>Alertas</th>
                  <th>Estado</th>
                  <th>Origen</th>
                  {datos.columnas.map((c) => <th key={c.clave} className={c.importe ? 'num' : undefined}>{c.nombre}</th>)}
                </tr>
              </thead>
              <tbody>
                {datos.filas.map((f, i) => (
                  <tr key={f.id} className={`fila-clic${seleccion.has(f.id) ? ' fila-marcada' : ''}`} onClick={() => setDetalle(f.id)}>
                    <td className="fija fija-n num texto-suave">{(pagina - 1) * POR_PAGINA + i + 1}</td>
                    <td className="fija fija-sel" onClick={(e) => e.stopPropagation()}>
                      {editable && <input type="checkbox" checked={seleccion.has(f.id)} onChange={() => alternar(f.id)} aria-label={`Marcar ${f.serie}-${f.numero}`} />}
                    </td>
                    <td className="fija fija-tipo">
                      <strong className="mono">{f.tipo}</strong>
                      {f.tipoNombre && <small className="texto-suave bloque recorte" title={f.tipoNombre}>{f.tipoNombre}</small>}
                    </td>
                    <td className="fija fija-doc mono"><span className="bloque">{f.serie}</span><span className="bloque">{f.numero}</span></td>
                    <td className="fija fija-tercero">
                      {!sinDocumento(f.nroDoc) && <span className="bloque mono">{f.nroDoc}</span>}
                      <span className="bloque recorte" title={f.razonSocial ?? undefined}>{f.razonSocial || 'Sin identificar'}</span>
                    </td>
                    <td className="celda-alertas"><ChipsAlertas alertas={f.alertas} compacto /></td>
                    <td><Insignia estado={f.estado} texto={nombreEstado(f.estado)} />{f.motivoExclusion && <div className="motivo recorte" title={f.motivoExclusion}>{f.motivoExclusion}</div>}</td>
                    <td className="nowrap">{ORIGEN[f.origen]}</td>
                    {datos.columnas.map((c) => (
                      <td key={c.clave} className={c.importe ? 'num' : 'nowrap'}>{c.importe ? soles(Number(f.sire[c.clave] || 0)) : f.sire[c.clave]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} className="fija fija-pie">{etiquetaTotales(estado, datos.totales.cantidad)}</td>
                  <td />
                  <td />
                  <td />
                  {datos.columnas.map((c) => (
                    <td key={c.clave} className="num">{c.clave in datos.totales.importes ? soles(datos.totales.importes[c.clave]) : ''}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>}
          <div className="paginacion">
            <button type="button" className="boton boton-secundario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
            <span>{(pagina - 1) * POR_PAGINA + 1}–{Math.min(pagina * POR_PAGINA, datos.totalFilas)} de {datos.totalFilas} · Página {pagina} de {paginas}</span>
            <button type="button" className="boton boton-secundario" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
          </div>
          </div>
          {detalle && (
            <FichaComprobante key={detalle} ruta={`${base}/comprobantes/${detalle}`} editable={!!editable} registro={registro} onCerrar={() => setDetalle(null)}
              onDecidir={async (nuevo) => { if (await decidir([detalle], nuevo)) setDetalle(null); }}
              onExcluir={() => setDialogo({ tipo: 'excluir', ids: [detalle] })}
              onEliminar={() => setDialogo({ tipo: 'eliminar', ids: [detalle] })} />
          )}
          </div>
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
        <Excluir registro={registro} cantidad={dialogo.ids.length} onCerrar={() => setDialogo(null)}
          onConfirmar={async (motivo) => {
            if (await decidir(dialogo.ids, 'EXCLUIDA', motivo)) {
              setDialogo(null);
              setDetalle(null);
            }
          }} />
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
    </div>
  );
}

function Excluir({ registro, cantidad, onCerrar, onConfirmar }: { registro: Registro; cantidad: number; onCerrar: () => void; onConfirmar: (motivo: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  return (
    <Modal titulo={cantidad === 1 ? 'Excluir comprobante' : `Excluir ${cantidad} comprobantes`} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        await onConfirmar(motivo.trim());
        setEnviando(false);
      }}>
        <p>{registro === 'COMPRA' ? 'No entrará a la declaración.' : 'La venta no entrará a la declaración.'} Puedes revertirlo cuando quieras.</p>
        <div className="motivos" role="group" aria-label="Motivos frecuentes">
          {MOTIVOS_EXCLUSION[registro].map((m) => (
            <button key={m} type="button" className={`chip${motivo === m ? ' activo' : ''}`} aria-pressed={motivo === m} onClick={() => setMotivo(m)}>{m}</button>
          ))}
        </div>
        <Campo etiqueta="Motivo" ayuda="Elige uno de arriba o escribe el tuyo. Queda en la bitácora.">
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} rows={2} required autoFocus />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || motivo.trim().length < 3}>{enviando ? 'Excluyendo…' : 'Excluir'}</button>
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
            {filas.slice(0, 5).map((f) => <li key={f.id} className="mono">{f.serie}-{f.numero} · {f.razonSocial ?? f.nroDoc} · {f.sire['Total CP']}</li>)}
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
function FichaComprobante({ ruta: rutaFicha, editable, registro, onCerrar, onDecidir, onExcluir, onEliminar }: {
  ruta: string; editable: boolean; registro: Registro; onCerrar: () => void;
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
          <nav className="revision-ficha-pestanas" aria-label="Detalles del comprobante">
            {([['resumen', 'Resumen'], ['tributos', 'Tributos'], ['origen', 'Origen']] as const).map(([id, texto]) => (
              <button type="button" key={id} aria-current={seccion === id ? 'page' : undefined} onClick={() => setSeccion(id)}>{texto}</button>
            ))}
          </nav>
          <div hidden={seccion !== 'resumen'}>
          {f.alertas.length > 0 && (
            <ul className="alertas-ficha">
              {f.alertas.map((a) => (
                <li key={a.codigo} className={`alerta-ficha chip-${a.severidad.toLowerCase()}`}>
                  <Icono nombre={ICONO_SEVERIDAD[a.severidad]} />
                  <div>
                    <strong>{a.nombre}</strong> <span className="texto-suave">· {NOMBRE_SEVERIDAD[a.severidad]} · regla v{a.version}</span>
                    <div>{a.mensaje}</div>
                    {a.descripcion && <small className="texto-suave">{a.descripcion}</small>}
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
                {f.estado !== 'EXCLUIDA' && <button type="button" className="boton boton-secundario" onClick={onExcluir}><Icono nombre="excluir" tamano={16} /> Excluir</button>}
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
                {Object.entries(f.datosOrigen).filter(([, v]) => v !== '').map(([k, v]) => <tr key={k}><td>{k}</td><td className="mono">{v}</td></tr>)}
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
