import { useEffect, useState, type ReactNode } from 'react';
import { ErrorApi } from '../api';

export function Modal({ titulo, onCerrar, children, ancho = 520 }: { titulo: string; onCerrar: () => void; children: ReactNode; ancho?: number }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  return (
    <div className="modal-fondo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: ancho }}>
        <div className="modal-cabecera">
          <h2>{titulo}</h2>
          <button type="button" className="boton-icono" onClick={onCerrar} aria-label="Cerrar">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Campo({ etiqueta, error, ayuda, children }: { etiqueta: string; error?: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className={`campo${error ? ' con-error' : ''}`}>
      <span className="campo-etiqueta">{etiqueta}</span>
      {children}
      {error ? <span className="campo-error">{error}</span> : ayuda ? <span className="campo-ayuda">{ayuda}</span> : null}
    </label>
  );
}

export function Aviso({ tipo = 'info', children }: { tipo?: 'info' | 'error' | 'exito' | 'atencion'; children: ReactNode }) {
  return <div className={`aviso aviso-${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>{children}</div>;
}

const COLOR_ESTADO: Record<string, string> = {
  PENDIENTE: 'gris',
  PROCESADO_CON_OBSERVACIONES: 'ambar',
  EN_REVISION_HUMANA: 'azul',
  VALIDADO: 'verde',
  DECLARADO: 'morado',
  ACTIVO: 'verde',
  INACTIVO: 'gris',
  BAJA: 'rojo',
};

export function Insignia({ estado, texto }: { estado: string; texto: string }) {
  return <span className={`insignia insignia-${COLOR_ESTADO[estado] ?? 'gris'}`}>{texto}</span>;
}

/** Envía un formulario y muestra el error de la API sin perder lo escrito. */
export function useEnvio() {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorApi | null>(null);
  async function enviar<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setEnviando(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ErrorApi ? e : new ErrorApi(0, 'No se pudo conectar con el servidor.'));
      return undefined;
    } finally {
      setEnviando(false);
    }
  }
  return { enviando, error, enviar, limpiar: () => setError(null) };
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <p className="cargando">{texto}</p>;
}
