import { esquemaCrearUsuario, LIMITES, NOMBRE_ROL, revisarTexto, ROLES, type Rol } from '@rer/compartido';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Avatar, Aviso, Campo, Cargando, Modal, PaginacionTabla, useEnvio, Vacio } from '../componentes/ui';
import { fechaHora, navegarPestanas, normalizarTexto, useTitulo } from '../formato';
import { useSesion } from '../sesion';
import { Icono } from '../componentes/iconos';
import './usuarios.css';

interface Usuario {
  id: string;
  nombre: string;
  correo: string;
  roles: Rol[];
  estado: 'ACTIVO' | 'INACTIVO';
  totpActivo: boolean;
  ultimoIngreso: string | null;
  empresasVigentes: number;
}

type Dialogo = { tipo: 'crear' } | { tipo: 'editar'; u: Usuario } | { tipo: 'estado'; u: Usuario };
type FiltroEstado = 'TODOS' | 'ACTIVO' | 'INACTIVO';

export function Usuarios() {
  const { puede, cuenta } = useSesion();
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('TODOS');
  const [filtroRol, setFiltroRol] = useState<string>('TODOS');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const gestiona = puede('usuarios.gestionar');

  useTitulo('Usuarios');

  const cargar = useCallback(() => {
    api<Usuario[]>('GET', '/usuarios').then(setLista).catch(() => setLista([]));
  }, []);
  useEffect(cargar, [cargar]);
  const terminar = (texto?: string) => {
    setDialogo(null);
    if (texto) setMensaje(texto);
    cargar();
  };

  const todos = lista ?? [];
  const activosCount = todos.filter((u) => u.estado === 'ACTIVO').length;
  const inactivosCount = todos.filter((u) => u.estado === 'INACTIVO').length;

  const filtrados = todos.filter((u) => {
    if (filtroEstado !== 'TODOS' && u.estado !== filtroEstado) return false;
    if (filtroRol !== 'TODOS' && !u.roles.includes(filtroRol as Rol)) return false;
    const q = normalizarTexto(buscar);
    if (!q) return true;
    return normalizarTexto(`${u.nombre} ${u.correo} ${u.roles.map((r) => NOMBRE_ROL[r]).join(' ')}`).includes(q);
  });
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = filtrados.slice((paginaActual - 1) * porPagina, paginaActual * porPagina);
  const hayFiltros = Boolean(buscar.trim() || filtroEstado !== 'TODOS' || filtroRol !== 'TODOS');

  return (
    <div className="usuarios-pagina">
      <div className="encabezado usuarios-encabezado">
        <div>
          <h1>Usuarios</h1>
          <p className="texto-suave">Personas del estudio con acceso a RER Control y estado de su seguridad.</p>
        </div>
        {gestiona && <button type="button" className="boton" onClick={() => setDialogo({ tipo: 'crear' })}><Icono nombre="mas" tamano={16} /> Crear usuario</button>}
      </div>
      {mensaje && <Aviso tipo="exito">{mensaje}</Aviso>}
      {!lista ? <Cargando /> : (
        <div className="usuarios-card">
          <div className="usuarios-toolbar">
            <div className="usuarios-toolbar-izq">
              <div
                className="usuarios-tabs"
                role="tablist"
                aria-label="Filtrar usuarios por estado"
                onKeyDown={(e) => navegarPestanas(e, ['TODOS', 'ACTIVO', 'INACTIVO'] as const, filtroEstado, (v) => { setFiltroEstado(v); setPagina(1); })}
              >
                {([
                  ['TODOS', 'Todos', todos.length],
                  ['ACTIVO', 'Activos', activosCount],
                  ['INACTIVO', 'Inactivos', inactivosCount],
                ] as const).map(([val, label, count]) => (
                  <button
                    key={val}
                    type="button"
                    role="tab"
                    className="usuarios-tab"
                    aria-selected={filtroEstado === val}
                    onClick={() => { setFiltroEstado(val); setPagina(1); }}
                  >
                    <span>{label}</span>
                    <span className="usuarios-tab-num">{count}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="usuarios-toolbar-der">
              <label className="buscador usuarios-buscador">
                <Icono nombre="buscar" tamano={16} />
                <input
                  type="search"
                  placeholder="Buscar usuario, correo o rol…"
                  aria-label="Buscar usuario"
                  value={buscar}
                  onChange={(e) => { setBuscar(e.target.value); setPagina(1); }}
                />
              </label>
              <select
                className="usuarios-select"
                aria-label="Filtrar por rol"
                value={filtroRol}
                onChange={(e) => { setFiltroRol(e.target.value); setPagina(1); }}
              >
                <option value="TODOS">Rol: Todos</option>
                {ROLES.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
              </select>
            </div>
          </div>

          {visibles.length === 0 ? (
            <div style={{ padding: 24 }}>
              <Vacio icono="buscar" titulo="No hay usuarios que coincidan">
                {hayFiltros && (
                  <button type="button" className="enlace" onClick={() => { setBuscar(''); setFiltroEstado('TODOS'); setFiltroRol('TODOS'); setPagina(1); }}>
                    Limpiar filtros
                  </button>
                )}
              </Vacio>
            </div>
          ) : (
            <div className="usuarios-tabla-wrap">
              <table className="tabla tabla-adaptable usuarios-tabla">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Estado</th>
                    <th>Roles</th>
                    <th>2FA</th>
                    <th className="col-num">Empresas</th>
                    <th>Último ingreso</th>
                    {gestiona && <th className="col-acciones-hd">Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((u) => (
                    <tr key={u.id}>
                      <td data-principal="true">
                        <div className="usuario-celda">
                          <Avatar nombre={u.nombre} tamano="md" estado={u.estado} />
                          <div>
                            <div className="usuario-nombre-linea">
                              <strong>{u.nombre}</strong>
                              {u.id === cuenta?.id && <span className="etiqueta-yo">tú</span>}
                            </div>
                            <div className="usuario-correo">{u.correo}</div>
                          </div>
                        </div>
                      </td>
                      <td data-etiqueta="Estado">
                        <span className={`usr-badge ${u.estado === 'ACTIVO' ? 'usr-badge-activo' : 'usr-badge-inactivo'}`}>
                          <span className="usr-dot" aria-hidden="true" />
                          <span>{u.estado === 'ACTIVO' ? 'Activo' : 'Desactivado'}</span>
                        </span>
                      </td>
                      <td data-etiqueta="Roles">
                        <div className="usr-roles">
                          {u.roles.map((r) => <span key={r} className={`usr-badge usr-rol-${r}`}>{NOMBRE_ROL[r]}</span>)}
                        </div>
                      </td>
                      <td data-etiqueta="2FA">
                        <span className={`usr-badge ${u.totpActivo ? 'usr-badge-2fa-on' : 'usr-badge-2fa-off'}`}>
                          {u.totpActivo ? <Icono nombre="check" tamano={12} /> : <Icono nombre="info" tamano={12} />}
                          <span>{u.totpActivo ? 'Activo' : 'Pendiente'}</span>
                        </span>
                      </td>
                      <td className="col-num" data-etiqueta="Empresas">
                        <span className={`usr-empresas-pill${u.empresasVigentes === 0 ? ' cero' : ''}`}>{u.empresasVigentes}</span>
                      </td>
                      <td data-etiqueta="Último ingreso" className="usr-fecha">{fechaHora(u.ultimoIngreso)}</td>
                      {gestiona && (
                        <td className="celda-acciones" data-etiqueta="Acciones">
                          <div className="acciones-fila">
                            <button
                              type="button"
                              className="usr-icon-btn"
                              data-tooltip="Editar"
                              aria-label={`Editar a ${u.nombre}`}
                              onClick={() => setDialogo({ tipo: 'editar', u })}
                            >
                              <Icono nombre="editar" tamano={16} />
                            </button>
                            {u.id !== cuenta?.id && (
                              <button
                                type="button"
                                className={u.estado === 'ACTIVO' ? 'usr-icon-btn usr-icon-btn-peligro' : 'usr-icon-btn usr-icon-btn-exito'}
                                data-tooltip={u.estado === 'ACTIVO' ? 'Desactivar' : 'Reactivar'}
                                aria-label={`${u.estado === 'ACTIVO' ? 'Desactivar' : 'Reactivar'} a ${u.nombre}`}
                                onClick={() => setDialogo({ tipo: 'estado', u })}
                              >
                                <Icono nombre={u.estado === 'ACTIVO' ? 'excluir' : 'checkCirculo'} tamano={16} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <PaginacionTabla
            pagina={paginaActual}
            totalPaginas={totalPaginas}
            totalFilas={filtrados.length}
            porPagina={porPagina}
            opciones={[10, 20, 25]}
            onCambiarPagina={setPagina}
            onCambiarPorPagina={setPorPagina}
          />
        </div>
      )}
      {dialogo?.tipo === 'crear' && <CrearUsuario onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'editar' && <EditarUsuario u={dialogo.u} esPropio={dialogo.u.id === cuenta?.id} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'estado' && <CambiarEstadoUsuario u={dialogo.u} onCerrar={() => setDialogo(null)} onListo={terminar} />}
    </div>
  );
}

interface PropsDialogo {
  onCerrar: () => void;
  onListo: (mensaje?: string) => void;
}

function ElegirRoles({ roles, onCambio }: { roles: Rol[]; onCambio: (r: Rol[]) => void }) {
  const sinRoles = roles.length === 0;
  return (
    <fieldset className={`casillas${sinRoles ? ' casillas-error' : ''}`}>
      <legend>Roles</legend>
      {ROLES.map((r) => (
        <label key={r}>
          <input type="checkbox" checked={roles.includes(r)} onChange={(e) => onCambio(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} />
          {NOMBRE_ROL[r]}
        </label>
      ))}
      {sinRoles && <span className="campo-error" role="alert">Selecciona al menos un rol.</span>}
    </fieldset>
  );
}

function CrearUsuario({ onCerrar, onListo }: PropsDialogo) {
  const [dni, setDni] = useState('');
  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [correoVisitado, setCorreoVisitado] = useState(false);
  const [dniConsultado, setDniConsultado] = useState<string | null>(null);
  const [roles, setRoles] = useState<Rol[]>(['PRACTICANTE']);
  const [temporal, setTemporal] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();
  const consulta = useEnvio();
  const correoValido = esquemaCrearUsuario.shape.correo.safeParse(correo).success;
  const nombreMal = nombre.trim() ? revisarTexto(nombre) ?? undefined : undefined;

  if (temporal) {
    return (
      <Modal titulo="Usuario creado" onCerrar={() => onListo('Usuario creado.')}>
        <p>Entrega esta contraseña temporal a {nombre}. Solo se muestra esta vez; al ingresar tendrá que crear una nueva.</p>
        <p className="temporal mono">{temporal}</p>
        {(roles.includes('CONTADOR') || roles.includes('ADMINISTRADOR')) && (
          <p className="texto-suave">Por su rol, en el primer ingreso también activará el código de verificación.</p>
        )}
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={() => void navigator.clipboard?.writeText(temporal)}>Copiar</button>
          <button type="button" className="boton" onClick={() => onListo('Usuario creado.')}>Listo</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal titulo="Crear usuario" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!correoValido || nombreMal || consulta.enviando || enviando) return;
        const r = await enviar(() => api<{ contrasenaTemporal: string }>('POST', '/usuarios', { nombre, correo, roles }));
        if (r) setTemporal(r.contrasenaTemporal);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="DNI (opcional)" ayuda="Con los 8 dígitos puedes traer el nombre; si la consulta no está disponible, escríbelo a mano.">
          <input inputMode="numeric" autoComplete="off" maxLength={8} value={dni} disabled={consulta.enviando || enviando}
            onChange={(e) => {
              setDni(e.target.value.replace(/\D/g, ''));
              if (dniConsultado) { setNombre(''); setDniConsultado(null); }
              consulta.limpiar();
            }} autoFocus />
        </Campo>
        <button type="button" className="boton boton-secundario consulta-ruc" disabled={dni.length !== 8 || consulta.enviando || enviando}
          onClick={async () => {
            setNombre('');
            setDniConsultado(null);
            const datos = await consulta.enviar(() => api<{ dni: string; nombre: string }>('GET', `/usuarios/consulta-dni/${dni}`));
            if (datos && datos.dni === dni) {
              setNombre(datos.nombre);
              setDniConsultado(datos.dni);
            }
          }}>
          <Icono nombre="buscar" /> {consulta.enviando ? 'Consultando…' : 'Consultar DNI'}
        </button>
        {consulta.error && <Aviso tipo="error">{consulta.error.message}</Aviso>}
        {dniConsultado && <Aviso tipo="info">Nombre obtenido de la consulta de DNI. Revisa los datos antes de crear el usuario.</Aviso>}
        <Campo etiqueta="Nombre completo" error={nombreMal ?? error?.errorDe('nombre')}>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={LIMITES.nombreUsuario} required />
        </Campo>
        <Campo etiqueta="Correo electrónico" error={error?.errorDe('correo') ?? (correoVisitado && !correoValido ? 'Ingresa un correo válido, por ejemplo nombre@empresa.com.' : undefined)}>
          <input type="email" autoComplete="email" value={correo} onChange={(e) => setCorreo(e.target.value)}
            onBlur={() => setCorreoVisitado(true)} maxLength={160} required />
        </Campo>
        <ElegirRoles roles={roles} onCambio={setRoles} />
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || consulta.enviando || !nombre.trim() || !!nombreMal || !correoValido || roles.length === 0}>Crear</button>
        </div>
      </form>
    </Modal>
  );
}

function EditarUsuario({ u, esPropio, onCerrar, onListo }: PropsDialogo & { u: Usuario; esPropio: boolean }) {
  const [nombre, setNombre] = useState(u.nombre);
  const [roles, setRoles] = useState<Rol[]>(u.roles);
  const [confirmaQuitarAdmin, setConfirmaQuitarAdmin] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const quitaPropioAdmin = esPropio && u.roles.includes('ADMINISTRADOR') && !roles.includes('ADMINISTRADOR');
  return (
    <Modal titulo="Editar usuario" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (quitaPropioAdmin && !confirmaQuitarAdmin) return;
        const r = await enviar(async () => {
          if (nombre !== u.nombre) await api('PATCH', `/usuarios/${u.id}`, { nombre });
          if ([...roles].sort().join() !== [...u.roles].sort().join()) await api('PUT', `/usuarios/${u.id}/roles`, { roles });
          return true;
        });
        if (r) onListo('Cambios guardados.');
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Correo"><input value={u.correo} disabled /></Campo>
        <Campo etiqueta="Nombre completo" error={nombre.trim() ? revisarTexto(nombre) ?? undefined : undefined}>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={LIMITES.nombreUsuario} required />
        </Campo>
        <ElegirRoles roles={roles} onCambio={(r) => { setRoles(r); if (r.includes('ADMINISTRADOR')) setConfirmaQuitarAdmin(false); }} />
        {quitaPropioAdmin && (
          <>
            <Aviso tipo="atencion">Estás quitándote el rol de Administrador. Al guardar perderás acceso a la gestión de usuarios y configuración.</Aviso>
            <label className="interruptor">
              <input type="checkbox" checked={confirmaQuitarAdmin} onChange={(e) => setConfirmaQuitarAdmin(e.target.checked)} />
              Confirmo que quiero quitarme el rol de Administrador
            </label>
          </>
        )}
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || roles.length === 0 || !nombre.trim() || !!revisarTexto(nombre) || (quitaPropioAdmin && !confirmaQuitarAdmin)}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function CambiarEstadoUsuario({ u, onCerrar, onListo }: PropsDialogo & { u: Usuario }) {
  const desactivar = u.estado === 'ACTIVO';
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo={desactivar ? 'Desactivar usuario' : 'Reactivar usuario'} onCerrar={onCerrar}>
      <p>
        {desactivar
          ? `${u.nombre} no podrá ingresar y se cerrarán sus sesiones abiertas. Lo que ya hizo se conserva con su nombre.`
          : `${u.nombre} podrá volver a ingresar con su contraseña.`}
      </p>
      {desactivar && u.empresasVigentes > 0 && <Aviso tipo="atencion">Tiene {u.empresasVigentes} empresas asignadas: reasígnalas primero.</Aviso>}
      {error && <Aviso tipo="error">{error.message}</Aviso>}
      <div className="acciones-modal">
        <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
        <button type="button" className={desactivar ? 'boton boton-peligro' : 'boton'} disabled={enviando}
          onClick={async () => {
            const r = await enviar(() => api('PATCH', `/usuarios/${u.id}`, { estado: desactivar ? 'INACTIVO' : 'ACTIVO' }));
            if (r) onListo(desactivar ? 'Usuario desactivado.' : 'Usuario reactivado.');
          }}>{desactivar ? 'Desactivar' : 'Reactivar'}</button>
      </div>
    </Modal>
  );
}
