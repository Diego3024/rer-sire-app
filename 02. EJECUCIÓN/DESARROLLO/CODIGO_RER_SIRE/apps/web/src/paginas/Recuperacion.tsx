import { revisarContrasena } from '@rer/compartido';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { CampoClave, EnviarAcceso, MarcoAcceso } from '../componentes/Acceso';
import { Aviso, Campo, useEnvio } from '../componentes/ui';
import { ReglasContrasena } from './Ingreso';

function Tarjeta({ children }: { children: React.ReactNode }) {
  return (
    <MarcoAcceso>
      {children}
      <Link className="enlace" to="/">Volver a ingresar</Link>
    </MarcoAcceso>
  );
}

export function Recuperar() {
  const [correo, setCorreo] = useState('');
  const [listo, setListo] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();
  return (
    <Tarjeta>
      <h1>Recuperar contraseña</h1>
      {listo ? <Aviso tipo="exito">{listo}</Aviso> : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          const r = await enviar(() => api<{ mensaje: string }>('POST', '/contrasenas/recuperacion', { correo }));
          if (r) setListo(r.mensaje);
        }}>
          <p className="texto-suave">Escribe tu correo y te enviaremos un enlace para crear una nueva contraseña.</p>
          {error && <Aviso tipo="error">{error.message}</Aviso>}
          <Campo etiqueta="Correo">
            <input type="email" autoComplete="email" value={correo} onChange={(e) => setCorreo(e.target.value)} required autoFocus />
          </Campo>
          <EnviarAcceso enviando={enviando} texto="Enviar enlace" pendiente="Enviando…" />
        </form>
      )}
    </Tarjeta>
  );
}

export function Restablecer() {
  const [parametros] = useSearchParams();
  const token = parametros.get('token') ?? '';
  const [nueva, setNueva] = useState('');
  const [listo, setListo] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();
  return (
    <Tarjeta>
      <h1>Crea una nueva contraseña</h1>
      {listo ? <Aviso tipo="exito">{listo}</Aviso> : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          const r = await enviar(() => api<{ mensaje: string }>('POST', '/contrasenas/restablecer', { token, nueva }));
          if (r) setListo(r.mensaje);
        }}>
          {error && <Aviso tipo="error">{error.message}</Aviso>}
          <CampoClave etiqueta="Nueva contraseña" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required autoFocus />
          <ReglasContrasena valor={nueva} />
          <EnviarAcceso enviando={enviando} bloqueado={revisarContrasena(nueva) !== null}
            texto="Guardar contraseña" pendiente="Guardando…" />
        </form>
      )}
    </Tarjeta>
  );
}
