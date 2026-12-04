import { NOMBRE_ROL, revisarContrasena } from '@rer/compartido';
import { useState } from 'react';
import { api } from '../api';
import { CampoClave } from '../componentes/Acceso';
import { Icono } from '../componentes/iconos';
import { Avatar, Aviso, Campo, useEnvio } from '../componentes/ui';
import { useTitulo } from '../formato';
import { useSesion } from '../sesion';
import { ReglasContrasena } from './Ingreso';
import './mi-cuenta.css';

export function MiCuenta() {
  const { cuenta, recargarCuenta } = useSesion();
  useTitulo('Mi cuenta');
  return (
    <div className="cuenta-pagina">
      <div className="cuenta-encabezado">
        <h1>Mi cuenta</h1>
        <p className="texto-suave">Administra tu perfil, seguridad de acceso y contraseña.</p>
      </div>

      <div className="cuenta-stack">
        <section className="cuenta-card" aria-label="Resumen de perfil">
          <div className="cuenta-perfil">
            <div className="cuenta-perfil-izq">
              <Avatar nombre={cuenta!.nombre} tamano="lg" estado="ACTIVO" />
              <div>
                <h2 className="cuenta-perfil-nombre">{cuenta!.nombre}</h2>
                <div className="cuenta-perfil-correo">{cuenta!.correo}</div>
                <div className="cuenta-perfil-roles">
                  {cuenta!.roles.map((r) => (
                    <span key={r} className={`cta-badge cta-rol cta-rol-${r}`}>{NOMBRE_ROL[r]}</span>
                  ))}
                </div>
              </div>
            </div>
            <span className={`cta-badge ${cuenta!.totpActivo ? 'cta-2fa-ok' : 'cta-2fa-pend'}`}>
              <Icono nombre={cuenta!.totpActivo ? 'check' : 'alerta'} tamano={13} />
              <span>{cuenta!.totpActivo ? '2FA activo' : '2FA pendiente'}</span>
            </span>
          </div>
        </section>

        <SegundoFactor activo={cuenta!.totpActivo} obligatorio={cuenta!.exigeSegundoFactor} onActivado={recargarCuenta} />
        <CambiarContrasena />
      </div>
    </div>
  );
}

function CambiarContrasena() {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirma, setConfirma] = useState('');
  const [listo, setListo] = useState<string | null>(null);
  const { enviando, error, enviar } = useEnvio();
  const distinta = confirma.length > 0 && confirma !== nueva;
  const invalido = enviando || !actual || revisarContrasena(nueva) !== null || nueva !== confirma;

  return (
    <section className="cuenta-card" aria-labelledby="titulo-cambiar-clave">
      <div className="cuenta-card-cabecera">
        <div>
          <h2 id="titulo-cambiar-clave">Cambiar contraseña</h2>
          <p>Usa una contraseña segura que no utilices en otros servicios.</p>
        </div>
      </div>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (distinta || nueva !== confirma) return;
        const r = await enviar(() => api<{ mensaje: string }>('PUT', '/mi-cuenta/contrasena', { actual, nueva }));
        if (r) {
          setListo(r.mensaje);
          setActual('');
          setNueva('');
          setConfirma('');
        }
      }}>
        <div className="cuenta-card-cuerpo">
          {listo && <Aviso tipo="exito">{listo}</Aviso>}
          {error && <Aviso tipo="error">{error.message}</Aviso>}
          <div className="cuenta-form-campos">
            <CampoClave etiqueta="Contraseña actual" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} required />
            <CampoClave etiqueta="Nueva contraseña" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required />
            <ReglasContrasena valor={nueva} />
            <CampoClave
              etiqueta="Confirmar nueva contraseña"
              autoComplete="new-password"
              value={confirma}
              onChange={(e) => setConfirma(e.target.value)}
              error={distinta ? 'Las contraseñas no coinciden.' : undefined}
              required
            />
          </div>
        </div>
        <div className="cuenta-card-pie">
          <small>Al guardar se cerrarán las demás sesiones activas en otros dispositivos.</small>
          <button className="boton" disabled={invalido}>Cambiar contraseña</button>
        </div>
      </form>
    </section>
  );
}

function SegundoFactor({ activo, obligatorio, onActivado }: { activo: boolean; obligatorio: boolean; onActivado: () => Promise<void> }) {
  const [qr, setQr] = useState<{ qr: string; secreto: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const { enviando, error, enviar } = useEnvio();

  return (
    <section className="cuenta-card" aria-labelledby="titulo-2fa">
      <div className="cuenta-card-cabecera">
        <div>
          <h2 id="titulo-2fa">Verificación en dos pasos (2FA)</h2>
          <p>Protege tu cuenta con un código temporal de 6 dígitos desde tu aplicación autenticadora.</p>
        </div>
      </div>
      <div className="cuenta-card-cuerpo">
        {activo ? (
          <div className="cuenta-2fa-fila">
            <div className="cuenta-2fa-info">
              <span className="cuenta-2fa-ico cuenta-2fa-ico-ok" aria-hidden="true">
                <Icono nombre="checkCirculo" tamano={20} />
              </span>
              <div>
                <strong>Código de verificación activo</strong>
                <p>Cada inicio de sesión te pedirá el código generado por Google Authenticator o Microsoft Authenticator.</p>
              </div>
            </div>
            <span className="cta-badge cta-2fa-ok"><Icono nombre="check" tamano={13} /> Protegido</span>
          </div>
        ) : (
          <>
            {error && <Aviso tipo="error">{error.message}</Aviso>}
            {!qr ? (
              <div className="cuenta-2fa-fila">
                <div className="cuenta-2fa-info">
                  <span className="cuenta-2fa-ico cuenta-2fa-ico-pend" aria-hidden="true">
                    <Icono nombre="alerta" tamano={20} />
                  </span>
                  <div>
                    <strong>Aún no está activado</strong>
                    <p>{obligatorio ? 'Tu rol exige activar la verificación en dos pasos.' : 'Es opcional para tu rol, pero añade una capa extra de seguridad a tu cuenta.'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="boton"
                  disabled={enviando}
                  onClick={async () => setQr((await enviar(() => api<{ qr: string; secreto: string }>('POST', '/mi-cuenta/segundo-factor'))) ?? null)}
                >
                  Activar 2FA
                </button>
              </div>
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
      </div>
    </section>
  );
}
