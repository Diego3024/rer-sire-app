import { NOMBRE_ROL, revisarContrasena } from '@rer/compartido';
import { useState } from 'react';
import { api } from '../api';
import { Aviso, Campo, useEnvio } from '../componentes/ui';
import { useSesion } from '../sesion';
import { ReglasContrasena } from './Ingreso';

export function MiCuenta() {
  const { cuenta, recargarCuenta } = useSesion();
  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Mi cuenta</h1>
          <p className="texto-suave">{cuenta!.nombre} · {cuenta!.correo} · {cuenta!.roles.map((r) => NOMBRE_ROL[r]).join(' · ')}</p>
        </div>
      </div>
      <div className="rejilla">
        <CambiarContrasena />
        <SegundoFactor activo={cuenta!.totpActivo} obligatorio={cuenta!.exigeSegundoFactor} onActivado={recargarCuenta} />
      </div>
    </>
  );
}

function CambiarContrasena() {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [listo, setListo] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();
  return (
    <section className="tarjeta">
      <h2>Cambiar contraseña</h2>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('PUT', '/mi-cuenta/contrasena', { actual, nueva }));
        if (r) {
          setListo(r.mensaje);
          setActual('');
          setNueva('');
        }
      }}>
        {listo && <Aviso tipo="exito">{listo}</Aviso>}
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Contraseña actual"><input type="password" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} required /></Campo>
        <Campo etiqueta="Nueva contraseña"><input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required /></Campo>
        <ReglasContrasena valor={nueva} />
        <button className="boton" disabled={enviando || revisarContrasena(nueva) !== null}>Cambiar contraseña</button>
      </form>
    </section>
  );
}

function SegundoFactor({ activo, obligatorio, onActivado }: { activo: boolean; obligatorio: boolean; onActivado: () => Promise<void> }) {
  const [qr, setQr] = useState<{ qr: string; secreto: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  return (
    <section className="tarjeta">
      <h2>Código de verificación</h2>
      {activo ? (
        <Aviso tipo="exito">Activo. Cada ingreso te pide el código de tu aplicación autenticadora.</Aviso>
      ) : (
        <>
          <p className="texto-suave">{obligatorio ? 'Tu rol lo exige.' : 'Es opcional para tu rol, pero protege mejor tu cuenta.'} Usa una aplicación autenticadora en tu celular.</p>
          {error && <Aviso tipo="error">{error.message}</Aviso>}
          {!qr ? (
            <button type="button" className="boton" disabled={enviando}
              onClick={async () => setQr((await enviar(() => api<{ qr: string; secreto: string }>('POST', '/mi-cuenta/segundo-factor'))) ?? null)}>Activar</button>
          ) : (
            <form onSubmit={async (e) => {
              e.preventDefault();
              const r = await enviar(() => api('POST', '/mi-cuenta/segundo-factor/confirmacion', { codigo }));
              if (r) await onActivado();
            }}>
              <div className="qr">
                <img src={qr.qr} alt="Código QR para la aplicación autenticadora" width={200} height={200} />
                <small>Clave para escribir a mano: <code>{qr.secreto}</code></small>
              </div>
              <Campo etiqueta="Código de 6 dígitos">
                <input className="codigo" inputMode="numeric" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} required />
              </Campo>
              <button className="boton" disabled={enviando || codigo.length !== 6}>Confirmar</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
