import { esquemaProveedorObservado, NOMBRE_SEVERIDAD, revisarTexto, rucValido, SEVERIDADES, type Severidad } from '@rer/compartido';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAvisos } from '../componentes/avisos';
import { Icono } from '../componentes/iconos';
import { Aviso, Ayuda, Campo, Cargando, Modal, useEnvio, Vacio } from '../componentes/ui';
import { fechaHora, normalizarTexto, useTitulo } from '../formato';
import { useSesion } from '../sesion';
import './reglas.css';

const etiquetaCondicion = (c: string) => {
  const limpio = c.trim();
  if (!limpio) return limpio;
  return limpio.charAt(0).toLocaleUpperCase('es-PE') + limpio.slice(1).toLocaleLowerCase('es-PE');
};

interface Version {
  id: string;
  codigo: string;
  version: number;
  registro: 'COMPRA' | 'VENTA' | 'AMBOS';
  nombre: string;
  descripcion: string;
  severidad: Severidad;
  activa: boolean;
  parametros: Record<string, number | string[]>;
  estado: 'PROPUESTA' | 'VIGENTE' | 'REEMPLAZADA' | 'RECHAZADA';
  vigenteDesde: string | null;
  vigenteHasta: string | null;
  motivo: string;
  creadoEn: string;
  creadoPor: string | null;
  aprobadoEn: string | null;
  aprobadoPor: string | null;
}

interface Grupo {
  codigo: string;
  vigente: Version;
  propuesta: Version | null;
  historial: Version[];
}

interface Observado {
  ruc: string;
  condicion: string;
  fuente: string;
  registradoEn: string;
  registradoPor: string;
}

const ORDEN: Record<Severidad, number> = { CRITICA: 0, ALTA: 1, MEDIA: 2, INFO: 3 };
const REGISTRO = { COMPRA: 'Compras', VENTA: 'Ventas', AMBOS: 'Compras y ventas' } as const;
const PARAMETRO: Record<string, string> = {
  tolerancia: 'Tolerancia (S/)',
  umbral: 'Umbral (S/)',
  multiplo: 'Veces el promedio del mes',
  minimo_comprobantes: 'Mínimo de compras en el mes para comparar',
  tipos: 'Tipos de comprobante',
  meses_plazo: 'Meses de plazo',
};

function textoParametros(p: Record<string, number | string[]>) {
  const partes = Object.entries(p).map(([k, v]) => `${PARAMETRO[k] ?? k}: ${Array.isArray(v) ? v.join(', ') : v.toLocaleString('es-PE')}`);
  return partes.length ? partes.join(' · ') : 'Sin parámetros';
}

const ICONO_SEV: Record<Severidad, 'alerta' | 'info'> = {
  CRITICA: 'alerta',
  ALTA: 'alerta',
  MEDIA: 'alerta',
  INFO: 'info',
};

function BadgeSeveridad({ severidad }: { severidad: Severidad }) {
  return (
    <span className={`shadcn-badge shadcn-badge-sev-${severidad.toLowerCase()}`}>
      <Icono nombre={ICONO_SEV[severidad]} tamano={13} />
      <span>{NOMBRE_SEVERIDAD[severidad]}</span>
    </span>
  );
}

/** A14 · Reglas del estudio: todos las consultan; el administrador o el contador proponen cambios y el contador los aprueba. */
export function Reglas() {
  const { puede } = useSesion();
  const avisar = useAvisos();
  const [grupos, setGrupos] = useState<Grupo[] | null>(null);
  const [observados, setObservados] = useState<Observado[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editar, setEditar] = useState<Version | null>(null);
  const [rechazar, setRechazar] = useState<Version | null>(null);
  const [agregar, setAgregar] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [registro, setRegistro] = useState('TODAS');
  const [severidad, setSeveridad] = useState('TODAS');

  useTitulo('Reglas');

  const cargar = useCallback(async () => {
    try {
      const [g, o] = await Promise.all([api<Grupo[]>('GET', '/reglas'), api<Observado[]>('GET', '/reglas/proveedores-observados')]);
      setGrupos(g);
      setObservados(o);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void cargar(), [cargar]);

  const listo = (texto: string) => {
    setEditar(null);
    setRechazar(null);
    setAgregar(false);
    avisar({ tipo: 'exito', texto });
    void cargar();
  };
  const aprobar = async (v: Version) => {
    try {
      listo((await api<{ mensaje: string }>('POST', `/reglas/versiones/${v.id}/aprobacion`)).mensaje);
    } catch (e) {
      avisar({ tipo: 'error', texto: (e as Error).message });
    }
  };
  const propuestas = grupos?.filter((g) => g.propuesta) ?? [];
  const filtradas = grupos?.filter(({ vigente: v }) => {
    const termino = normalizarTexto(buscar);
    return (!termino || normalizarTexto(`${v.nombre} ${v.descripcion} ${v.codigo}`).includes(termino))
      && (registro === 'TODAS' || v.registro === registro || v.registro === 'AMBOS')
      && (severidad === 'TODAS' || v.severidad === severidad);
  }).sort((a, b) => ORDEN[a.vigente.severidad] - ORDEN[b.vigente.severidad] || a.vigente.nombre.localeCompare(b.vigente.nombre));

  return (
    <div className="reglas-pagina">
      <div className="encabezado reglas-encabezado">
        <div>
          <h1>Reglas</h1>
          <p className="texto-suave">Revisa los criterios que generan alertas en los comprobantes.</p>
        </div>
        <Ayuda titulo="Versiones" etiqueta="Ayuda">
          <span>Cada cambio crea una versión nueva con su motivo. El contador la aprueba y desde ese momento es la vigente; la anterior queda en el historial con su fecha de fin.</span>
          <span>Las alertas se recalculan en la próxima carga o con «Aplicar reglas» en la lista de cada mes, y muestran la versión que las generó.</span>
        </Ayuda>
      </div>
      <div className="reglas-alerta-shadcn" role="note">
        <Icono nombre="info" tamano={16} />
        <span>Las reglas generan alertas sin modificar el estado del comprobante.</span>
      </div>
      <div className="reglas-filtros">
        <div className="buscador reglas-buscador"><Icono nombre="buscar" /><input type="search" aria-label="Buscar regla" placeholder="Buscar regla..." value={buscar} onChange={(e) => setBuscar(e.target.value)} /></div>
        <select aria-label="Filtrar por aplicación" value={registro} onChange={(e) => setRegistro(e.target.value)}>
          <option value="TODAS">Aplicación: Todas</option><option value="COMPRA">Compras</option><option value="VENTA">Ventas</option>
        </select>
        <select aria-label="Filtrar por severidad" value={severidad} onChange={(e) => setSeveridad(e.target.value)}>
          <option value="TODAS">Severidad: Todas</option>
          {SEVERIDADES.map((s) => <option key={s} value={s}>{NOMBRE_SEVERIDAD[s]}</option>)}
        </select>
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {propuestas.length > 0 && (
        <Aviso tipo="atencion">
          {propuestas.length === 1 ? 'Hay 1 cambio esperando aprobación' : `Hay ${propuestas.length} cambios esperando aprobación`}
          {puede('reglas.aprobar') ? ': revísalos abajo.' : ' del contador.'}
        </Aviso>
      )}
      {!grupos ? <Cargando /> : filtradas?.length === 0 ? (
        <div className="vacio" role="status">No hay reglas con esos filtros.
          <button type="button" className="enlace" onClick={() => { setBuscar(''); setRegistro('TODAS'); setSeveridad('TODAS'); }}>Limpiar filtros</button>
        </div>
      ) : (
        <div className="shadcn-table-card reglas-tabla">
          <table className="tabla tabla-adaptable shadcn-table">
            <thead>
              <tr>
                <th>Regla</th>
                <th>Aplica a</th>
                <th>Severidad</th>
                <th>Parámetros</th>
                <th>Versión vigente</th>
                <th className="col-acciones-hd">{puede('reglas.configurar') ? 'Acciones' : ''}</th>
              </tr>
            </thead>
            <tbody>
              {filtradas?.map((g) => (
                <ReglaFila key={g.codigo} g={g} puedeConfigurar={puede('reglas.configurar')} puedeAprobar={puede('reglas.aprobar')}
                  onEditar={() => setEditar(g.vigente)} onAprobar={() => aprobar(g.propuesta!)} onRechazar={() => setRechazar(g.propuesta!)} />
              ))}
            </tbody>
            <tfoot>
              <tr className="shadcn-table-footer">
                <td colSpan={4}>Selecciona una versión para consultar su fecha de vigencia.</td>
                <td colSpan={2} className="shadcn-footer-conteo">Mostrando <strong>{filtradas?.length}</strong> de <strong>{grupos.length}</strong> reglas</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <section className="tarjeta seccion reglas-proveedores" aria-labelledby="titulo-proveedores">
        <div className="encabezado">
          <div>
            <h2 id="titulo-proveedores">Proveedores observados</h2>
            <p className="texto-suave">RUC con condición No Habido, No Hallado o de baja. La regla «Proveedor observado por SUNAT» alerta sus compras como críticas.</p>
          </div>
          {puede('reglas.configurar') && <button type="button" className="boton" onClick={() => setAgregar(true)}>Agregar RUC</button>}
        </div>
        {!observados ? <Cargando /> : observados.length === 0 ? (
          <Vacio icono="empresas" titulo="No hay proveedores observados">Cuando la consulta RUC de SUNAT muestre un proveedor como No Habido, agrégalo aquí.</Vacio>
        ) : (
          <div className="shadcn-table-card reglas-proveedores-tabla"><table className="tabla tabla-compacta tabla-adaptable shadcn-table">
            <thead><tr><th>RUC</th><th>Condición</th><th>Fuente</th><th>Registrado</th><th className="col-acciones-hd">{puede('reglas.configurar') ? 'Acciones' : ''}</th></tr></thead>
            <tbody>
              {observados.map((o) => (
                <tr key={o.ruc}>
                  <td className="mono" data-principal="true">{o.ruc}</td>
                  <td data-etiqueta="Condición"><span className="shadcn-badge shadcn-badge-sev-critica"><Icono nombre="alerta" tamano={13} /><span>{etiquetaCondicion(o.condicion)}</span></span></td>
                  <td data-etiqueta="Fuente">{o.fuente}</td>
                  <td data-etiqueta="Registrado">{o.registradoPor} · {fechaHora(o.registradoEn)}</td>
                  <td className="celda-acciones" data-etiqueta="Acciones">
                    <div className="acciones-fila">
                    {puede('reglas.configurar') && (
                      <button type="button" className="shadcn-btn-outline shadcn-btn-danger" onClick={async () => {
                        try {
                          listo((await api<{ mensaje: string }>('DELETE', `/reglas/proveedores-observados/${o.ruc}`)).mensaje);
                        } catch (e) {
                          avisar({ tipo: 'error', texto: (e as Error).message });
                        }
                      }}>Retirar</button>
                    )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      {editar && <ProponerVersion v={editar} onCerrar={() => setEditar(null)} onListo={listo} />}
      {rechazar && <RechazarVersion v={rechazar} onCerrar={() => setRechazar(null)} onListo={listo} />}
      {agregar && <AgregarObservado onCerrar={() => setAgregar(false)} onListo={listo} />}
    </div>
  );
}

function ReglaFila({ g, puedeConfigurar, puedeAprobar, onEditar, onAprobar, onRechazar }: {
  g: Grupo; puedeConfigurar: boolean; puedeAprobar: boolean; onEditar: () => void; onAprobar: () => void; onRechazar: () => void;
}) {
  const v = g.vigente;
  const p = g.propuesta;
  return (
    <>
      <tr className={v.activa ? undefined : 'fila-apagada'}>
        <td className="col-regla" data-principal="true">
          <strong>{v.nombre}</strong>{!v.activa && <span className="etiqueta-yo">desactivada</span>}
          <div className="motivo">{v.descripcion}</div>
          {g.historial.length > 0 && (
            <details>
              <summary>Historial ({g.historial.length})</summary>
              <ul className="historial">
                {g.historial.map((h) => (
                  <li key={h.id}>
                    <strong>v{h.version}</strong> · {h.estado === 'RECHAZADA' ? 'rechazada' : `vigente hasta ${fechaHora(h.vigenteHasta)}`} · {NOMBRE_SEVERIDAD[h.severidad]}
                    {!h.activa && ' · desactivada'} · {textoParametros(h.parametros)}
                    <div className="motivo">{h.motivo} ({h.creadoPor ?? 'sistema'})</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </td>
        <td data-etiqueta="Aplica a">
          <span className="shadcn-badge shadcn-badge-scope">{REGISTRO[v.registro]}</span>
        </td>
        <td data-etiqueta="Severidad"><BadgeSeveridad severidad={v.severidad} /></td>
        <td className="texto-suave col-parametros" data-etiqueta="Parámetros">{textoParametros(v.parametros)}</td>
        <td data-etiqueta="Versión vigente">
          <details className="regla-version">
            <summary><span className="shadcn-badge shadcn-badge-version">v{v.version}</span></summary>
            <div className="motivo">Vigente desde {fechaHora(v.vigenteDesde)}</div>
          </details>
        </td>
        <td className="celda-acciones" data-etiqueta="Acciones">
          <div className="acciones-fila">
            {puedeConfigurar && !p && (
              <button type="button" className="shadcn-btn-outline" onClick={onEditar}>Proponer cambio</button>
            )}
          </div>
        </td>
      </tr>
      {p && (
        <tr className="fila-propuesta">
          <td colSpan={6}>
            <div className="propuesta">
              <div>
                <strong>Propuesta v{p.version}</strong> de {p.creadoPor} ({fechaHora(p.creadoEn)}):{' '}
                {NOMBRE_SEVERIDAD[p.severidad]}{p.activa ? '' : ' · desactivada'} · {textoParametros(p.parametros)}
                <div className="motivo">Motivo: {p.motivo}</div>
              </div>
              {puedeAprobar ? (
                <div className="botones">
                  <button type="button" className="boton" onClick={onAprobar}>Aprobar</button>
                  <button type="button" className="boton boton-secundario" onClick={onRechazar}>Rechazar</button>
                </div>
              ) : <span className="texto-suave">Espera la aprobación del contador</span>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function ProponerVersion({ v, onCerrar, onListo }: { v: Version; onCerrar: () => void; onListo: (t: string) => void }) {
  const [severidad, setSeveridad] = useState<Severidad>(v.severidad);
  const [activa, setActiva] = useState(v.activa);
  const [parametros, setParametros] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(v.parametros).map(([k, x]) => [k, Array.isArray(x) ? x.join(', ') : String(x)])),
  );
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  const motivoLimpio = motivo.trim();
  const motivoError = motivoLimpio ? revisarTexto(motivo) ?? undefined : undefined;
  const convertir = () => Object.fromEntries(Object.entries(parametros).map(([k, x]) => [
    k, Array.isArray(v.parametros[k]) ? x.split(',').map((s) => s.trim()).filter(Boolean) : Number(x.replace(',', '.')),
  ]));
  return (
    <Modal titulo={`Proponer cambio · ${v.nombre}`} onCerrar={onCerrar} confirmarDescarte={Boolean(motivoLimpio)}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (motivoLimpio.length < 5 || motivoError) return;
        const r = await enviar(() => api<{ mensaje: string }>('POST', `/reglas/${v.codigo}/versiones`, { severidad, activa, parametros: convertir(), motivo }));
        if (r) onListo(r.mensaje);
      }}>
        <p className="texto-suave">Se crea la versión {v.version + 1}. Se aplica cuando el contador la apruebe.</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Severidad">
          <select value={severidad} onChange={(e) => setSeveridad(e.target.value as Severidad)}>
            {SEVERIDADES.map((s) => <option key={s} value={s}>{NOMBRE_SEVERIDAD[s]}</option>)}
          </select>
        </Campo>
        <label className="interruptor">
          <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Regla activa (si se desactiva, deja de generar alertas)
        </label>
        {Object.keys(parametros).map((k) => (
          <Campo key={k} etiqueta={PARAMETRO[k] ?? k} ayuda={Array.isArray(v.parametros[k]) ? 'Códigos de 2 dígitos separados por comas' : undefined}>
            <input value={parametros[k]} inputMode={Array.isArray(v.parametros[k]) ? 'text' : 'decimal'} onChange={(e) => setParametros({ ...parametros, [k]: e.target.value })} required />
          </Campo>
        ))}
        <Campo etiqueta="Motivo del cambio" ayuda={`Mínimo 5 caracteres (${motivoLimpio.length}/500). Queda en la versión y en la bitácora.`} error={motivoError}>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || motivoLimpio.length < 5 || !!motivoError}>Proponer</button>
        </div>
      </form>
    </Modal>
  );
}

function RechazarVersion({ v, onCerrar, onListo }: { v: Version; onCerrar: () => void; onListo: (t: string) => void }) {
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  const motivoLimpio = motivo.trim();
  const motivoError = motivoLimpio ? revisarTexto(motivo) ?? undefined : undefined;
  return (
    <Modal titulo={`Rechazar la versión ${v.version}`} onCerrar={onCerrar} confirmarDescarte={Boolean(motivoLimpio)}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (motivoLimpio.length < 3 || motivoError) return;
        const r = await enviar(() => api<{ mensaje: string }>('POST', `/reglas/versiones/${v.id}/rechazo`, { motivo }));
        if (r) onListo(r.mensaje);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Motivo" ayuda={`Mínimo 3 caracteres (${motivoLimpio.length}/500).`} error={motivoError}>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500} required autoFocus />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || motivoLimpio.length < 3 || !!motivoError}>Rechazar</button>
        </div>
      </form>
    </Modal>
  );
}

function AgregarObservado({ onCerrar, onListo }: { onCerrar: () => void; onListo: (t: string) => void }) {
  const [ruc, setRuc] = useState('');
  const [condicion, setCondicion] = useState('NO HABIDO');
  const [fuente, setFuente] = useState('Consulta RUC de SUNAT');
  const { enviando, error, enviar } = useEnvio();
  const condiciones = esquemaProveedorObservado.shape.condicion.options;
  const rucOk = rucValido(ruc);
  const rucError = ruc.length === 11 && !rucOk ? 'RUC no válido: revisa los 11 dígitos.' : undefined;
  return (
    <Modal titulo="Agregar proveedor observado" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!rucOk) return;
        const r = await enviar(() => api<{ mensaje: string }>('POST', '/reglas/proveedores-observados', { ruc, condicion, fuente }));
        if (r) onListo(r.mensaje);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="RUC" error={rucError ?? error?.errorDe('ruc')}>
          <input className="mono" inputMode="numeric" maxLength={11} value={ruc} onChange={(e) => setRuc(e.target.value.replace(/\D/g, ''))} required autoFocus />
        </Campo>
        <Campo etiqueta="Condición">
          <select value={condicion} onChange={(e) => setCondicion(e.target.value)}>{condiciones.map((c) => <option key={c} value={c}>{etiquetaCondicion(c)}</option>)}</select>
        </Campo>
        <Campo etiqueta="Fuente" ayuda="Por ejemplo: Consulta RUC de SUNAT del 19/11/2026.">
          <input value={fuente} onChange={(e) => setFuente(e.target.value)} maxLength={120} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !rucOk}><Icono nombre="check" tamano={16} /> Agregar</button>
        </div>
      </form>
    </Modal>
  );
}
