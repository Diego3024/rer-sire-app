import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ErrorApi } from '../api';
import { Icono, type NombreIcono } from './iconos';

export function Modal({ titulo, onCerrar, children, ancho = 520 }: { titulo: string; onCerrar: () => void; children: ReactNode; ancho?: number }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    // Con dos ventanas abiertas (la ficha y, encima, «Excluir»), Esc cierra solo la de arriba.
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const abiertas = document.querySelectorAll('.modal');
      if (abiertas[abiertas.length - 1] === caja.current) onCerrar();
    };
    window.addEventListener('keydown', tecla);
    // Al abrir, el foco entra al diálogo (si nada lo pidió con autoFocus); al cerrar, vuelve a donde estaba.
    if (!caja.current?.contains(document.activeElement)) {
      caja.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.boton-icono)')?.focus();
    }
    return () => {
      window.removeEventListener('keydown', tecla);
      anterior?.focus?.();
    };
  }, [onCerrar]);
  return (
    <div className="modal-fondo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div ref={caja} className="modal" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: ancho }}>
        <div className="modal-cabecera">
          <h2>{titulo}</h2>
          <button type="button" className="boton-icono" onClick={onCerrar} aria-label="Cerrar"><Icono nombre="x" /></button>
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
  const icono: NombreIcono = tipo === 'error' || tipo === 'atencion' ? 'alerta' : tipo === 'exito' ? 'check' : 'info';
  return (
    <div className={`aviso aviso-${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>
      <Icono nombre={icono} />
      <div>{children}</div>
    </div>
  );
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
  POR_REVISAR: 'ambar',
  CONTABILIZADA: 'verde',
  EXCLUIDA: 'gris',
  CRITICA: 'rojo',
  ALTA: 'naranja',
  MEDIA: 'ambar',
  INFO: 'azul',
};

export function Insignia({ estado, texto }: { estado: string; texto: string }) {
  return <span className={`insignia insignia-${COLOR_ESTADO[estado] ?? 'gris'}`}>{texto}</span>;
}

/** Migas de pan (patrón Breadcrumbs): dónde estoy y cómo vuelvo. */
export function Migas({ pasos }: { pasos: Array<{ texto: string; a?: string }> }) {
  return (
    <nav className="migas" aria-label="Ruta">
      <ol>
        {pasos.map((p, i) => (
          <li key={i}>{p.a && i < pasos.length - 1 ? <Link to={p.a}>{p.texto}</Link> : <span aria-current={i === pasos.length - 1 ? 'page' : undefined}>{p.texto}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

/** Ayuda contextual: un «?» que abre una explicación corta junto al elemento. */
export function Ayuda({ titulo, children }: { titulo: string; children: ReactNode }) {
  const [abierta, setAbierta] = useState(false);
  const id = useId();
  const caja = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierta(false);
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierta(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierta]);
  return (
    <span className="ayuda" ref={caja}>
      <button type="button" className="ayuda-boton" aria-expanded={abierta} aria-controls={id} aria-label={`Ayuda: ${titulo}`} onClick={() => setAbierta(!abierta)}>
        <Icono nombre="ayuda" tamano={16} />
      </button>
      {abierta && (
        <span id={id} role="note" className="ayuda-globo">
          <strong>{titulo}</strong>
          {children}
        </span>
      )}
    </span>
  );
}

/** Estado vacío que dice qué hacer a continuación. */
export function Vacio({ icono = 'documento', titulo, children }: { icono?: NombreIcono; titulo: string; children?: ReactNode }) {
  return (
    <div className="vacio">
      <Icono nombre={icono} tamano={28} />
      <strong>{titulo}</strong>
      {children && <div className="vacio-texto">{children}</div>}
    </div>
  );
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
      setError(e instanceof ErrorApi ? e : new ErrorApi(0, 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo otra vez.'));
      return undefined;
    } finally {
      setEnviando(false);
    }
  }
  return { enviando, error, enviar, limpiar: () => setError(null) };
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <p className="cargando" role="status"><span className="girando" aria-hidden="true" />{texto}</p>;
}
