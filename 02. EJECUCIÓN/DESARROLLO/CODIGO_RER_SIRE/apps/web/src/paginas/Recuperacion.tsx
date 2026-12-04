import { revisarContrasena } from '@rer/compartido';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { CampoClave, EnviarAcceso, MarcoAcceso } from '../componentes/Acceso';
import { Icono } from '../componentes/iconos';
import { Aviso, Campo, useEnvio } from '../componentes/ui';
import { useTitulo } from '../formato';
import { ReglasContrasena } from './Ingreso';

function Tarjeta({ children }: { children: React.ReactNode }) {
  return (
    <MarcoAcceso>
      {children}
      <Link className="acceso-volver" to="/">
        <Icono nombre="flechaIzquierda" tamano={16} />
        <span>Volver a ingresar</span>
      </Link>
    </MarcoAcceso>
  );
}

export function Recuperar() {
  const [correo, setCorreo] = useState('');
  const [listo, setListo] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();
  useTitulo('Recuperar contraseña');
  return (
    <Tarjeta>
      <h1>Recuperar contraseña</h1>
      {listo ? <Aviso tipo="exito" titulo="Revisa tu bandeja de entrada">{listo}</Aviso> : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          const r = await enviar(() => api<{ mensaje: string }>('POST', '/contrasenas/recuperacion', { correo }));
          if (r) setListo(r.mensaje);
        }}>
          <p className="acceso-subtitulo">Escribe tu correo y te enviaremos un enlace para crear una nueva contraseña.</p>
          {error && <Aviso tipo="error" titulo="No se pudo enviar">{error.message}</Aviso>}
          <Campo etiqueta="Correo electrónico">
            <input type="email" autoComplete="email" placeholder="nombre@empresa.com" value={correo} onChange={(e) => setCorreo(e.target.value)} required autoFocus />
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
  useTitulo('Restablecer contraseña');
  return (
    <Tarjeta>
      <h1>Crea una nueva contraseña</h1>
      {listo ? <Aviso tipo="exito" titulo="Contraseña actualizada">{listo}</Aviso> : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          const r = await enviar(() => api<{ mensaje: string }>('POST', '/contrasenas/restablecer', { token, nueva }));
          if (r) setListo(r.mensaje);
        }}>
          {error && <Aviso tipo="error" titulo="No se pudo actualizar">{error.message}</Aviso>}
          <CampoClave etiqueta="Nueva contraseña" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required autoFocus />
          <ReglasContrasena valor={nueva} />
          <EnviarAcceso enviando={enviando} bloqueado={revisarContrasena(nueva) !== null}
            texto="Guardar contraseña" pendiente="Guardando…" />
        </form>
      )}
    </Tarjeta>
  );
}
