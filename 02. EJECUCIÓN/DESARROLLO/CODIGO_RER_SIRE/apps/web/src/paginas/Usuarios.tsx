import { NOMBRE_ROL, ROLES, type Rol } from '@rer/compartido';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, Campo, Cargando, Insignia, Modal, useEnvio } from '../componentes/ui';
import { fechaHora } from '../formato';
import { useSesion } from '../sesion';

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

export function Usuarios() {
  const { puede, cuenta } = useSesion();
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const gestiona = puede('usuarios.gestionar');

  const cargar = useCallback(() => {
    api<Usuario[]>('GET', '/usuarios').then(setLista).catch(() => setLista([]));
  }, []);
  useEffect(cargar, [cargar]);
  const terminar = (texto?: string) => {
    setDialogo(null);
    if (texto) setMensaje(texto);
    cargar();
  };

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Usuarios</h1>
          <p className="texto-suave">Personas del estudio con acceso a RER Control.</p>
        </div>
        {gestiona && <button type="button" className="boton" onClick={() => setDialogo({ tipo: 'crear' })}>Crear usuario</button>}
      </div>
      {mensaje && <Aviso tipo="exito">{mensaje}</Aviso>}
      {!lista ? <Cargando /> : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr><th>Nombre</th><th>Correo</th><th>Roles</th><th>Empresas</th><th>Estado</th><th>Último ingreso</th>{gestiona && <th />}</tr>
            </thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.id}>
                  <td>{u.nombre}{u.id === cuenta?.id && <span className="etiqueta-yo">tú</span>}</td>
                  <td>{u.correo}</td>
                  <td>{u.roles.map((r) => NOMBRE_ROL[r]).join(' · ')}</td>
                  <td>{u.empresasVigentes}</td>
                  <td><Insignia estado={u.estado} texto={u.estado === 'ACTIVO' ? 'Activo' : 'Desactivado'} /></td>
                  <td>{fechaHora(u.ultimoIngreso)}</td>
                  {gestiona && (
                    <td className="acciones-fila">
                      <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'editar', u })}>Editar</button>
                      {u.id !== cuenta?.id && (
                        <button type="button" className="enlace" onClick={() => setDialogo({ tipo: 'estado', u })}>{u.estado === 'ACTIVO' ? 'Desactivar' : 'Reactivar'}</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialogo?.tipo === 'crear' && <CrearUsuario onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'editar' && <EditarUsuario u={dialogo.u} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'estado' && <CambiarEstadoUsuario u={dialogo.u} onCerrar={() => setDialogo(null)} onListo={terminar} />}
    </>
  );
}

interface PropsDialogo {
  onCerrar: () => void;
  onListo: (mensaje?: string) => void;
}

function ElegirRoles({ roles, onCambio }: { roles: Rol[]; onCambio: (r: Rol[]) => void }) {
  return (
    <fieldset className="casillas">
      <legend>Roles</legend>
      {ROLES.map((r) => (
        <label key={r}>
          <input type="checkbox" checked={roles.includes(r)} onChange={(e) => onCambio(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} />
          {NOMBRE_ROL[r]}
        </label>
      ))}
    </fieldset>
  );
}

function CrearUsuario({ onCerrar, onListo }: PropsDialogo) {
  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [roles, setRoles] = useState<Rol[]>(['PRACTICANTE']);
  const [temporal, setTemporal] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();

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
        const r = await enviar(() => api<{ contrasenaTemporal: string }>('POST', '/usuarios', { nombre, correo, roles }));
        if (r) setTemporal(r.contrasenaTemporal);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Nombre completo" error={error?.errorDe('nombre')}><input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} required autoFocus /></Campo>
        <Campo etiqueta="Correo" error={error?.errorDe('correo')}><input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} required /></Campo>
        <ElegirRoles roles={roles} onCambio={setRoles} />
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || roles.length === 0}>Crear</button>
        </div>
      </form>
    </Modal>
  );
}

function EditarUsuario({ u, onCerrar, onListo }: PropsDialogo & { u: Usuario }) {
  const [nombre, setNombre] = useState(u.nombre);
  const [roles, setRoles] = useState<Rol[]>(u.roles);
  const { enviando, error, enviar } = useEnvio();
  return (
    <Modal titulo="Editar usuario" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(async () => {
          if (nombre !== u.nombre) await api('PATCH', `/usuarios/${u.id}`, { nombre });
          if ([...roles].sort().join() !== [...u.roles].sort().join()) await api('PUT', `/usuarios/${u.id}/roles`, { roles });
          return true;
        });
        if (r) onListo('Cambios guardados.');
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Correo"><input value={u.correo} disabled /></Campo>
        <Campo etiqueta="Nombre completo"><input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} required /></Campo>
        <ElegirRoles roles={roles} onCambio={setRoles} />
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || roles.length === 0}>Guardar</button>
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
