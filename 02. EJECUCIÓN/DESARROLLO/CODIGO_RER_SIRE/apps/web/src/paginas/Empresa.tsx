import { LIMITES, nombrePeriodo, revisarTexto, TRANSICIONES, type EstadoPeriodo, type Transicion } from '@rer/compartido';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ErrorApi } from '../api';
import { useAvisos } from '../componentes/avisos';
import { Aviso, Campo, Cargando, Insignia, Modal, useEnvio } from '../componentes/ui';
import { fecha, fechaHora, hoyLima, nombreEstado } from '../formato';
import { useSesion } from '../sesion';
import { ComprobantesDelMes } from './Comprobantes';
import { Vencimiento, type Persona } from './Empresas';
import './empresa.css';

interface Ficha {
  id: string;
  ruc: string;
  razonSocial: string;
  domicilioFiscal: string | null;
  estado: 'ACTIVO' | 'BAJA';
  fechaBaja: string | null;
  motivoBaja: string | null;
  titular: Persona | null;
  apoyo: Persona | null;
  credencial: { registradaEn: string; registradaPor: string } | null;
  asignaciones: Array<{
    id: string; tipo: 'TITULAR' | 'APOYO'; vigenteDesde: string; vigenteHasta: string | null;
    motivo: string; motivoFin: string | null; usuario: string; asignadoPor: string; retiradoPor: string | null;
  }>;
  periodos: Array<{ id: string; anioMes: string; estado: EstadoPeriodo; vencimiento: string | null; numeroOrden: string | null; automatico: boolean }>;
}

interface DetallePeriodo {
  id: string;
  anioMes: string;
  estado: EstadoPeriodo;
  vencimiento: string | null;
  numeroOrden: string | null;
  automatico: boolean;
  historial: Array<{ desde: string | null; hacia: string; motivo: string | null; fechaHora: string; usuario: string }>;
}

type Dialogo =
  | { tipo: 'editar' }
  | { tipo: 'baja' }
  | { tipo: 'reactivar' }
  | { tipo: 'asignar'; rol: 'TITULAR' | 'APOYO' }
  | { tipo: 'retirar' | 'promover'; persona: Persona; rol: 'TITULAR' | 'APOYO' }
  | { tipo: 'credencial' }
  | { tipo: 'transicion'; t: Transicion };

export function Empresa() {
  const { id } = useParams();
  const { periodo, puede, elegirPeriodo } = useSesion();
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [mes, setMes] = useState<DetallePeriodo | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const avisar = useAvisos();
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [seccion, setSeccion] = useState<'periodos' | 'cartera' | 'sire'>('periodos');
  const abrirMes = useEnvio();

  const cargar = useCallback(async () => {
    try {
      setFicha(await api<Ficha>('GET', `/empresas/${id}`));
      setMes(await api<DetallePeriodo>('GET', `/empresas/${id}/periodos/${periodo}`).catch((e) => {
        if (e instanceof ErrorApi && e.estado === 404) return null;
        throw e;
      }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, periodo]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const terminar = (texto?: string) => {
    setDialogo(null);
    if (texto) avisar({ tipo: 'exito', texto });
    void cargar();
  };

  const migas = <Link className="ficha-volver" to="/empresas">← Volver a {puede('cartera.asignar') ? 'Empresas' : 'Mis empresas'}</Link>;
  if (error) return <>{migas}<Aviso tipo="error">{error}</Aviso></>;
  if (!ficha) return <Cargando />;
  const activa = ficha.estado === 'ACTIVO';
  const acciones = mes ? TRANSICIONES.filter((t) => t.desde === mes.estado && puede(t.permiso)) : [];

  return (
    <div className="ficha-empresa">
      {migas}
      <div className="encabezado ficha-cabecera">
        <div>
          <h1>{ficha.razonSocial}</h1>
          <p className="texto-suave"><span className="mono">RUC {ficha.ruc}</span> · RER · {ficha.domicilioFiscal ?? 'Sin domicilio registrado'}</p>
        </div>
        <div className="botones">
          <Insignia estado={ficha.estado} texto={activa ? 'Activa' : 'Dada de baja'} />
          {puede('empresas.gestionar') && activa && <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'editar' })}>Editar</button>}
          {puede('empresas.gestionar') && activa && <details className="ficha-acciones"><summary className="boton boton-secundario">Más acciones ▾</summary><button type="button" className="boton boton-peligro" onClick={() => setDialogo({ tipo: 'baja' })}>Dar de baja</button></details>}
          {puede('empresas.gestionar') && !activa && <button type="button" className="boton" onClick={() => setDialogo({ tipo: 'reactivar' })}>Reactivar</button>}
        </div>
      </div>
      {!activa && <Aviso tipo="atencion">Dada de baja el {fecha(ficha.fechaBaja)}: {ficha.motivoBaja}. Su historial se conserva.</Aviso>}

      <div className="ficha-panel">
        <nav className="ficha-navegacion" aria-label="Secciones de la empresa">
          {([['periodos', 'Periodos'], ['cartera', 'Cartera'], ['sire', 'Credenciales SIRE']] as const).map(([clave, titulo]) => (
            <button type="button" key={clave} aria-current={seccion === clave ? 'page' : undefined} onClick={() => setSeccion(clave)}>{titulo}</button>
          ))}
        </nav>
      <div className="rejilla ficha-contenido">
        <section className="tarjeta ficha-periodo" hidden={seccion !== 'periodos'}>
          <p className="ficha-etiqueta">Periodo seleccionado</p>
          <h2>{nombrePeriodo(periodo)} {mes === null && <span className="ficha-sin-abrir">Aún no abierto</span>}</h2>
          {mes === undefined ? <Cargando /> : mes === null ? (
            <>
              <p className="texto-suave">Abre el mes para empezar a trabajar en este periodo.</p>
              {abrirMes.error && <Aviso tipo="error">{abrirMes.error.message}</Aviso>}
              {activa && puede('periodo.crear') && (
                <button type="button" className="boton" disabled={abrirMes.enviando}
                  onClick={async () => {
                    const r = await abrirMes.enviar(() => api('POST', `/empresas/${id}/periodos`, { anioMes: periodo }));
                    if (r) terminar(`${nombrePeriodo(periodo)} abierto en estado Pendiente.`);
                  }}>Abrir el mes</button>
              )}
            </>
          ) : (
            <>
              <dl className="datos">
                <dt>Estado</dt><dd><Insignia estado={mes.estado} texto={nombreEstado(mes.estado)} /></dd>
                <dt>Vencimiento SUNAT</dt><dd><Vencimiento fecha={mes.vencimiento} estado={mes.estado} /></dd>
                {mes.numeroOrden && <><dt>N.º de orden</dt><dd className="mono">{mes.numeroOrden}</dd></>}
                <dt>Apertura</dt><dd>{mes.automatico ? 'Automática (día 1)' : 'Manual'}</dd>
              </dl>
              {acciones.length > 0 && (
                <div className="botones">
                  {acciones.map((t) => (
                    <button key={t.hacia} type="button" className={t.exigeMotivo ? 'boton boton-secundario' : 'boton'} onClick={() => setDialogo({ tipo: 'transicion', t })}>{t.accion}</button>
                  ))}
                </div>
              )}
              <h3>Historial del mes</h3>
              <ol className="linea-tiempo">
                {mes.historial.map((h, i) => (
                  <li key={i}>
                    <strong>{nombreEstado(h.hacia)}</strong>
                    <span className="texto-suave"> · {h.usuario} · {fechaHora(h.fechaHora)}</span>
                    {h.motivo && <div className="motivo">{h.motivo}</div>}
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>

        {mes && seccion === 'periodos' && (
          <ComprobantesDelMes key={mes.id} clienteId={ficha.id} anioMes={mes.anioMes} conCredencial={!!ficha.credencial}
            editable={activa && ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'].includes(mes.estado)} />
        )}

        <section className="tarjeta ficha-seccion" hidden={seccion !== 'cartera'}>
          <h2>Cartera</h2>
          <dl className="datos">
            <dt>Titular</dt>
            <dd>
              {ficha.titular?.nombre ?? <span className="texto-alerta">Sin titular</span>}
              {activa && puede('cartera.asignar') && (
                <span className="acciones-linea">
                  <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'asignar', rol: 'TITULAR' })}>{ficha.titular ? 'Cambiar' : 'Asignar'}</button>
                  {ficha.titular && <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'retirar', persona: ficha.titular!, rol: 'TITULAR' })}>Retirar</button>}
                </span>
              )}
            </dd>
            <dt>Apoyo temporal</dt>
            <dd>
              {ficha.apoyo?.nombre ?? '—'}
              {activa && puede('cartera.asignar') && (
                <span className="acciones-linea">
                  {!ficha.apoyo && <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'asignar', rol: 'APOYO' })}>Asignar</button>}
                  {ficha.apoyo && <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'promover', persona: ficha.apoyo!, rol: 'APOYO' })}>Pasar a titular</button>}
                  {ficha.apoyo && <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'retirar', persona: ficha.apoyo!, rol: 'APOYO' })}>Retirar</button>}
                </span>
              )}
            </dd>
          </dl>
          <details>
            <summary>Historial de asignaciones ({ficha.asignaciones.length})</summary>
            <ul className="historial">
              {ficha.asignaciones.map((a) => (
                <li key={a.id}>
                  <strong>{a.usuario}</strong> · {a.tipo === 'TITULAR' ? 'Titular' : 'Apoyo'} desde {fechaHora(a.vigenteDesde)}
                  {a.vigenteHasta ? <> hasta {fechaHora(a.vigenteHasta)}</> : <span className="ok"> · vigente</span>}
                  <div className="motivo">Asignó {a.asignadoPor}: {a.motivo}{a.motivoFin && <> · Retiro{a.retiradoPor ? ` (${a.retiradoPor})` : ''}: {a.motivoFin}</>}</div>
                </li>
              ))}
            </ul>
          </details>
        </section>

        <section className="tarjeta ficha-seccion" hidden={seccion !== 'sire'}>
          <h2>Credenciales SIRE</h2>
          {ficha.credencial ? (
            <p>Configuradas el {fechaHora(ficha.credencial.registradaEn)} por {ficha.credencial.registradaPor}.</p>
          ) : (
            <p className="texto-suave">Sin configurar. Sin ellas, los comprobantes se cargan con el archivo de SIRE.</p>
          )}
          <p className="texto-suave">Por seguridad nadie puede ver las credenciales guardadas; solo registrarlas o reemplazarlas.</p>
          <PruebaConexion clienteId={ficha.id} disponible={activa && !!ficha.credencial}>
            {activa && puede('credenciales.registrar') && (
              <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'credencial' })}>{ficha.credencial ? 'Reemplazar' : 'Registrar'}</button>
            )}
          </PruebaConexion>
        </section>

        <section className="tarjeta ficha-meses" hidden={seccion !== 'periodos'}>
          <h2>Meses abiertos</h2>
          {ficha.periodos.length === 0 ? <p className="texto-suave">Ninguno todavía.</p> : (
            <table className="tabla tabla-compacta">
              <thead><tr><th>Mes</th><th>Estado</th><th>Vence</th></tr></thead>
              <tbody>
                {ficha.periodos.map((p) => (
                  <tr key={p.id} className={p.anioMes === periodo ? 'fila-activa' : ''}>
                    <td><button type="button" className="enlace" onClick={() => elegirPeriodo(p.anioMes)}>{nombrePeriodo(p.anioMes)}</button></td>
                    <td><Insignia estado={p.estado} texto={nombreEstado(p.estado)} /></td>
                    <td>{fecha(p.vencimiento)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
      </div>

      {dialogo?.tipo === 'editar' && <EditarEmpresa ficha={ficha} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'baja' && <DarDeBaja ficha={ficha} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'reactivar' && (
        <ConMotivo titulo="Reactivar empresa" boton="Reactivar" texto="La empresa vuelve a la cartera. Después tendrás que asignarle un titular."
          enviarA={(motivo) => api<{ mensaje: string }>('POST', `/empresas/${id}/reactivacion`, { motivo })} onCerrar={() => setDialogo(null)} onListo={terminar} />
      )}
      {dialogo?.tipo === 'asignar' && <Asignar clienteId={ficha.id} rol={dialogo.rol} ficha={ficha} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'retirar' && (
        <ConMotivo titulo={`Retirar ${dialogo.rol === 'TITULAR' ? 'titular' : 'apoyo temporal'}`} boton="Retirar"
          texto={`${dialogo.persona.nombre} dejará de ver esta empresa. Lo que ya hizo se conserva con su nombre.`}
          enviarA={(motivo) => api<{ mensaje: string }>('POST', `/empresas/${id}/asignaciones/${dialogo.persona.asignacionId}/retiro`, { motivo })}
          onCerrar={() => setDialogo(null)} onListo={terminar} />
      )}
      {dialogo?.tipo === 'promover' && (
        <ConMotivo titulo="Pasar el apoyo a titular" boton="Pasar a titular"
          texto={`${dialogo.persona.nombre} será el titular${ficha.titular ? ` en lugar de ${ficha.titular.nombre}` : ''}.`}
          enviarA={(motivo) => api('POST', `/empresas/${id}/asignaciones/${dialogo.persona.asignacionId}/promocion`, { motivo }).then(() => ({ mensaje: 'El apoyo ahora es el titular.' }))}
          onCerrar={() => setDialogo(null)} onListo={terminar} />
      )}
      {dialogo?.tipo === 'credencial' && <Credencial clienteId={ficha.id} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'transicion' && mes && <CambiarEstado clienteId={ficha.id} mes={mes} t={dialogo.t} onCerrar={() => setDialogo(null)} onListo={terminar} />}
    </div>
  );
}

interface PropsDialogo {
  onCerrar: () => void;
  onListo: (mensaje?: string) => void;
}

function ConMotivo({ titulo, boton, texto, enviarA, onCerrar, onListo }: PropsDialogo & { titulo: string; boton: string; texto: string; enviarA: (motivo: string) => Promise<{ mensaje: string }> }) {
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => enviarA(motivo));
        if (r) onListo(r.mensaje);
      }}>
        <p>{texto}</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Motivo"><textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} required autoFocus /></Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !motivo.trim()}>{boton}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditarEmpresa({ ficha, onCerrar, onListo }: PropsDialogo & { ficha: Ficha }) {
  const [razonSocial, setRazon] = useState(ficha.razonSocial);
  const [domicilioFiscal, setDomicilio] = useState(ficha.domicilioFiscal ?? '');
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo="Editar empresa" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('PATCH', `/empresas/${ficha.id}`, { razonSocial, domicilioFiscal }));
        if (r) onListo(r.mensaje);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="RUC" ayuda="El RUC identifica a la empresa y no se cambia."><input className="mono" value={ficha.ruc} disabled /></Campo>
        <Campo etiqueta="Razón social" error={(razonSocial.trim() ? revisarTexto(razonSocial) : null) ?? error?.errorDe('razonSocial')} ayuda={`${razonSocial.length} de ${LIMITES.razonSocial} caracteres`}>
          <input value={razonSocial} onChange={(e) => setRazon(e.target.value)} maxLength={LIMITES.razonSocial} required />
        </Campo>
        <Campo etiqueta="Domicilio fiscal" error={(domicilioFiscal.trim() ? revisarTexto(domicilioFiscal) : null) ?? error?.errorDe('domicilioFiscal')} ayuda={`${domicilioFiscal.length} de ${LIMITES.domicilioFiscal} caracteres`}>
          <input value={domicilioFiscal} onChange={(e) => setDomicilio(e.target.value)} maxLength={LIMITES.domicilioFiscal} />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function DarDeBaja({ ficha, onCerrar, onListo }: PropsDialogo & { ficha: Ficha }) {
  const [fechaBaja, setFecha] = useState(hoyLima());
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo="Dar de baja la empresa" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('POST', `/empresas/${ficha.id}/baja`, { fechaBaja, motivo }));
        if (r) onListo(r.mensaje);
      }}>
        <Aviso tipo="atencion">
          {ficha.razonSocial} dejará de aparecer en la cartera. Se retiran sus asignaciones y se eliminan sus credenciales SIRE.
          Su historial no se borra y se puede reactivar.
        </Aviso>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Fecha de baja"><input type="date" value={fechaBaja} onChange={(e) => setFecha(e.target.value)} required /></Campo>
        <Campo etiqueta="Motivo"><textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} required /></Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton boton-peligro" disabled={enviando || !motivo.trim()}>Dar de baja</button>
        </div>
      </form>
    </Modal>
  );
}

interface UsuarioLista {
  id: string;
  nombre: string;
  roles: string[];
  estado: string;
}

function Asignar({ clienteId, rol, ficha, onCerrar, onListo }: PropsDialogo & { clienteId: string; rol: 'TITULAR' | 'APOYO'; ficha: Ficha }) {
  const [usuarios, setUsuarios] = useState<UsuarioLista[]>([]);
  const [usuarioId, setUsuarioId] = useState('');
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  useEffect(() => {
    api<UsuarioLista[]>('GET', '/usuarios').then((lista) => setUsuarios(lista.filter((u) => u.estado === 'ACTIVO'
      && (u.roles.includes('PRACTICANTE') || (rol === 'APOYO' && u.roles.includes('CONTADOR')))
      && u.id !== ficha.titular?.usuarioId && u.id !== ficha.apoyo?.usuarioId))).catch(() => setUsuarios([]));
  }, [rol, ficha]);
  return (
    <Modal titulo={rol === 'TITULAR' ? (ficha.titular ? 'Cambiar titular' : 'Asignar titular') : 'Asignar apoyo temporal'} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api('POST', `/empresas/${clienteId}/asignaciones`, { usuarioId, tipo: rol, motivo }));
        if (r) onListo(rol === 'TITULAR' ? 'Titular asignado.' : 'Apoyo temporal asignado.');
      }}>
        <p className="texto-suave">
          {rol === 'TITULAR' ? 'El titular es el practicante responsable de la empresa.' : 'El apoyo temporal cubre una ausencia o una carga alta; puede ser otro practicante o el contador.'}
          {' '}Solo quien es titular o apoyo puede ver y trabajar la empresa.
        </p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta={rol === 'TITULAR' ? 'Practicante' : 'Persona'}>
          <select value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} required>
            <option value="">Elige…</option>
            {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}{u.roles.includes('CONTADOR') ? ' (contador)' : ''}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Motivo"><textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={2} required /></Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !usuarioId || !motivo.trim()}>Asignar</button>
        </div>
      </form>
    </Modal>
  );
}

interface Prueba {
  ok: boolean;
  autenticacion: { ok: boolean; detalle: string };
  autorizacion: { ok: boolean; detalle: string };
}

function PruebaConexion({ clienteId, disponible, children }: { clienteId: string; disponible: boolean; children: ReactNode }) {
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Prueba | null>(null);
  const [error, setError] = useState<string | null>(null);
  const probar = async () => {
    setEnviando(true);
    setResultado(null);
    setError(null);
    try {
      setResultado(await api<Prueba>('POST', `/empresas/${clienteId}/credencial-sire/prueba`));
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo conectar con el servidor.');
    } finally {
      setEnviando(false);
    }
  };
  return (
    <>
      <div className="botones">
        {children}
        {disponible && (
          <button type="button" className="boton boton-secundario" disabled={enviando} onClick={() => void probar()}>
            {enviando ? 'Probando conexión…' : 'Probar conexión'}
          </button>
        )}
      </div>
      {enviando && <p className="texto-suave">Consultando a SUNAT con las credenciales guardadas. Puede tardar hasta un minuto; no se descarga nada.</p>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {resultado && (
        <Aviso tipo={resultado.ok ? 'exito' : resultado.autenticacion.ok ? 'atencion' : 'error'}>
          <strong>{resultado.ok ? 'La conexión con SIRE funciona.' : resultado.autenticacion.ok ? 'Las credenciales son correctas, pero SIRE no respondió como se esperaba.' : 'No se pudo ingresar a SUNAT.'}</strong>
          <p><strong>{resultado.autenticacion.ok ? '✓' : '✗'} Ingreso a SUNAT (token):</strong> {resultado.autenticacion.detalle}</p>
          <p><strong>{resultado.autorizacion.ok ? '✓' : '✗'} Acceso a SIRE (compras y ventas):</strong> {resultado.autorizacion.detalle}</p>
        </Aviso>
      )}
    </>
  );
}

function Credencial({ clienteId, onCerrar, onListo }: PropsDialogo & { clienteId: string }) {
  const [d, setD] = useState({ clientId: '', clientSecret: '', usuarioSol: '', claveSol: '', codigo: '' });
  const { enviando, error, enviar } = useEnvio();
  const cambiar = (campo: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [campo]: e.target.value });
  return (
    <Modal titulo="Credenciales SIRE" onCerrar={onCerrar}>
      <form autoComplete="off" onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('PUT', `/empresas/${clienteId}/credencial-sire`, d));
        if (r) onListo(r.mensaje);
      }}>
        <p className="texto-suave">Son las credenciales de la API de SIRE que genera la empresa en SUNAT Operaciones en Línea. Se guardan cifradas y nadie podrá verlas después.</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="ID de cliente (client_id)"><input value={d.clientId} onChange={cambiar('clientId')} required /></Campo>
        <Campo etiqueta="Clave de cliente (client_secret)"><input type="password" autoComplete="new-password" value={d.clientSecret} onChange={cambiar('clientSecret')} required /></Campo>
        <Campo etiqueta="Usuario SOL"><input value={d.usuarioSol} onChange={cambiar('usuarioSol')} maxLength={20} required /></Campo>
        <Campo etiqueta="Clave SOL"><input type="password" autoComplete="new-password" value={d.claveSol} onChange={cambiar('claveSol')} required /></Campo>
        <Campo etiqueta="Tu código de verificación" ayuda="Para confirmar que eres tú.">
          <input className="codigo" inputMode="numeric" maxLength={6} value={d.codigo} onChange={(e) => setD({ ...d, codigo: e.target.value.replace(/\D/g, '') })} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || d.codigo.length !== 6}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function CambiarEstado({ clienteId, mes, t, onCerrar, onListo }: PropsDialogo & { clienteId: string; mes: DetallePeriodo; t: Transicion }) {
  const [motivo, setMotivo] = useState('');
  const [numeroOrden, setNumero] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const codigo = error?.datos.codigo;
  return (
    <Modal titulo={`${t.accion} · ${nombrePeriodo(mes.anioMes)}`} onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('POST', `/empresas/${clienteId}/periodos/${mes.anioMes}/transiciones`, {
          hacia: t.hacia, motivo: motivo || undefined, numeroOrden: numeroOrden || undefined, confirmarPendientes: confirmar || undefined,
        }));
        if (r) onListo(r.mensaje);
      }}>
        <p>El mes pasa de <strong>{nombreEstado(t.desde)}</strong> a <strong>{nombreEstado(t.hacia)}</strong>.</p>
        {t.hacia === 'DECLARADO' && <p className="texto-suave">Márcalo solo después de presentar el Formulario Virtual 621 en SUNAT. El sistema no declara por ti.</p>}
        {codigo === 'COMPRAS_POR_REVISAR' ? (
          <Aviso tipo="atencion">
            {error?.message} <Link to={`/empresas/${clienteId}/comprobantes/compras?estado=POR_REVISAR`}>Revisar las compras</Link>
            <label className="casilla-confirmar"><input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} /> Enviar de todas formas con {String(error?.datos.pendientes)} {error?.datos.pendientes === 1 ? 'compra' : 'compras'} por revisar</label>
          </Aviso>
        ) : codigo === 'DISCREPANCIAS_SUNAT' ? (
          <Aviso tipo="error">{error?.message} <Link to={`/empresas/${clienteId}/liquidacion`}>Ver la liquidación</Link></Aviso>
        ) : error && <Aviso tipo="error">{error.message}</Aviso>}
        {t.hacia === 'DECLARADO' && (
          <Campo etiqueta="Número de orden (opcional)"><input className="mono" value={numeroOrden} onChange={(e) => setNumero(e.target.value)} maxLength={20} /></Campo>
        )}
        <Campo etiqueta={t.exigeMotivo || confirmar ? 'Motivo' : 'Comentario (opcional)'} error={error?.errorDe('motivo')}
          ayuda={confirmar ? 'Explica por qué se envía con compras por revisar. Queda en la bitácora.' : undefined}>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} required={t.exigeMotivo || confirmar} />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || ((t.exigeMotivo || confirmar) && !motivo.trim())}>{confirmar ? 'Enviar con compras por revisar' : t.accion}</button>
        </div>
      </form>
    </Modal>
  );
}
