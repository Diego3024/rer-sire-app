import { LONGITUD_MINIMA_CONTRASENA, revisarContrasena } from '@rer/compartido';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Aviso, Campo, useEnvio } from '../componentes/ui';
import { useSesion, type Cuenta } from '../sesion';

type Respuesta =
  | { paso: 'CAMBIAR_CONTRASENA' | 'ACTIVAR_SEGUNDO_FACTOR' | 'SEGUNDO_FACTOR'; tokenParcial: string }
  | { paso: 'LISTO'; tokenAcceso: string; cuenta: Cuenta };

export function Ingreso() {
  const { iniciar, aviso } = useSesion();
  const [paso, setPaso] = useState<Respuesta | null>(null);
  const { enviando, error, enviar } = useEnvio();

  function avanzar(r: Respuesta | undefined) {
    if (!r) return;
    if (r.paso === 'LISTO') iniciar(r.tokenAcceso, r.cuenta);
    else setPaso(r);
  }

  return (
    <div className="ingreso">
      <div className="ingreso-tarjeta">
        <div className="marca marca-grande">
          <span className="marca-logo">RER</span>
          <div>
            <strong>RER Control</strong>
            <small>Estudio Contable ABC</small>
          </div>
        </div>
        {aviso && !paso && <Aviso tipo="atencion">{aviso}</Aviso>}
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        {!paso && <PasoCredenciales enviando={enviando} onEnviar={(c, k) => enviar(() => api<Respuesta>('POST', '/sesiones', { correo: c, contrasena: k })).then(avanzar)} />}
        {paso?.paso === 'CAMBIAR_CONTRASENA' && (
          <PasoNuevaContrasena enviando={enviando} onEnviar={(nueva) => enviar(() => api<Respuesta>('POST', '/sesiones/primera-contrasena', { tokenParcial: paso.tokenParcial, nueva })).then(avanzar)} />
        )}
        {paso?.paso === 'ACTIVAR_SEGUNDO_FACTOR' && (
          <PasoActivar tokenParcial={paso.tokenParcial} enviando={enviando} onEnviar={(codigo) => enviar(() => api<Respuesta>('POST', '/sesiones/segundo-factor', { tokenParcial: paso.tokenParcial, codigo })).then(avanzar)} />
        )}
        {paso?.paso === 'SEGUNDO_FACTOR' && (
          <PasoCodigo enviando={enviando} onEnviar={(codigo) => enviar(() => api<Respuesta>('POST', '/sesiones/segundo-factor', { tokenParcial: paso.tokenParcial, codigo })).then(avanzar)} />
        )}
        {paso && <button type="button" className="enlace" onClick={() => setPaso(null)}>Volver al inicio</button>}
      </div>
    </div>
  );
}

function PasoCredenciales({ enviando, onEnviar }: { enviando: boolean; onEnviar: (correo: string, clave: string) => void }) {
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); onEnviar(correo, clave); }}>
      <h1>Ingresar</h1>
      <Campo etiqueta="Correo">
        <input type="email" autoComplete="username" value={correo} onChange={(e) => setCorreo(e.target.value)} required autoFocus />
      </Campo>
      <Campo etiqueta="Contraseña">
        <input type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} required />
      </Campo>
      <button className="boton boton-ancho" disabled={enviando}>{enviando ? 'Verificando…' : 'Ingresar'}</button>
      <Link className="enlace" to="/recuperar">¿Olvidaste tu contraseña?</Link>
    </form>
  );
}

export function ReglasContrasena({ valor }: { valor: string }) {
  const largo = valor.length >= LONGITUD_MINIMA_CONTRASENA;
  const segura = largo && revisarContrasena(valor) === null;
  return (
    <ul className="reglas">
      <li className={largo ? 'cumple' : ''}>Al menos {LONGITUD_MINIMA_CONTRASENA} caracteres</li>
      <li className={segura ? 'cumple' : ''}>Que no sea una contraseña común ni solo números</li>
    </ul>
  );
}

function PasoNuevaContrasena({ enviando, onEnviar }: { enviando: boolean; onEnviar: (nueva: string) => void }) {
  const [nueva, setNueva] = useState('');
  const [repite, setRepite] = useState('');
  const distinta = repite.length > 0 && repite !== nueva;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!distinta) onEnviar(nueva); }}>
      <h1>Crea tu contraseña</h1>
      <p className="texto-suave">Tu contraseña actual es temporal. Crea una nueva para continuar.</p>
      <Campo etiqueta="Nueva contraseña">
        <input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required autoFocus />
      </Campo>
      <ReglasContrasena valor={nueva} />
      <Campo etiqueta="Repite la contraseña" error={distinta ? 'No coincide' : undefined}>
        <input type="password" autoComplete="new-password" value={repite} onChange={(e) => setRepite(e.target.value)} required />
      </Campo>
      <button className="boton boton-ancho" disabled={enviando || distinta || revisarContrasena(nueva) !== null}>Guardar y continuar</button>
    </form>
  );
}

function CampoCodigo({ valor, onCambio }: { valor: string; onCambio: (v: string) => void }) {
  return (
    <Campo etiqueta="Código de verificación" ayuda="Los 6 dígitos que muestra tu aplicación autenticadora.">
      <input className="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={valor}
        onChange={(e) => onCambio(e.target.value.replace(/\D/g, ''))} required autoFocus />
    </Campo>
  );
}

function PasoCodigo({ enviando, onEnviar }: { enviando: boolean; onEnviar: (codigo: string) => void }) {
  const [codigo, setCodigo] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onEnviar(codigo); }}>
      <h1>Código de verificación</h1>
      <p className="texto-suave">Abre tu aplicación autenticadora y escribe el código de RER Control.</p>
      <CampoCodigo valor={codigo} onCambio={setCodigo} />
      <button className="boton boton-ancho" disabled={enviando || codigo.length !== 6}>Verificar</button>
    </form>
  );
}

function PasoActivar({ tokenParcial, enviando, onEnviar }: { tokenParcial: string; enviando: boolean; onEnviar: (codigo: string) => void }) {
  const [qr, setQr] = useState<{ qr: string; secreto: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  useEffect(() => {
    api<{ qr: string; secreto: string }>('POST', '/sesiones/segundo-factor/activacion', { tokenParcial }).then(setQr).catch(() => setQr(null));
  }, [tokenParcial]);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onEnviar(codigo); }}>
      <h1>Activa el código de verificación</h1>
      <p className="texto-suave">
        Por tu rol, el ingreso necesita un segundo paso. Escanea este código con una aplicación autenticadora
        (Google Authenticator, Microsoft Authenticator u otra) y escribe el código que aparece.
      </p>
      {qr ? (
        <div className="qr">
          <img src={qr.qr} alt="Código QR para la aplicación autenticadora" width={200} height={200} />
          <small>¿No puedes escanearlo? Escribe esta clave: <code>{qr.secreto}</code></small>
        </div>
      ) : (
        <p className="cargando">Preparando el código…</p>
      )}
      <CampoCodigo valor={codigo} onCambio={setCodigo} />
      <button className="boton boton-ancho" disabled={enviando || codigo.length !== 6}>Activar e ingresar</button>
    </form>
  );
}
