import { useId, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Icono } from './iconos';
import './acceso.css';

export function MarcoAcceso({ children }: { children: ReactNode }) {
  return (
    <main className="acceso">
      <header className="acceso-marca">
        <span className="acceso-logo" aria-hidden="true">RER</span>
        <div>
          <strong>RER Control</strong>
          <span>Estudio Contable ABC</span>
        </div>
      </header>
      <div className="acceso-panel">
        <div className="acceso-contenido">{children}</div>
      </div>
    </main>
  );
}

type PropiedadesClave = Omit<ComponentPropsWithoutRef<'input'>, 'id' | 'type'> & {
  etiqueta: string;
  error?: string;
};

export function CampoClave({ etiqueta, error, ...props }: PropiedadesClave) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className={`campo${error ? ' con-error' : ''}`}>
      <label className="campo-etiqueta" htmlFor={id}>{etiqueta}</label>
      <div className="acceso-clave">
        <input {...props} id={id} type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
        <button type="button" className="boton-icono acceso-ojo" aria-controls={id}
          aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${etiqueta.toLocaleLowerCase()}`}
          onClick={() => setVisible((actual) => !actual)}>
          <Icono nombre={visible ? 'ojoNo' : 'ojo'} tamano={22} />
        </button>
      </div>
      {error && <span className="campo-error" id={`${id}-error`}>{error}</span>}
    </div>
  );
}

export function EnviarAcceso({ enviando, texto, pendiente, bloqueado = false }: {
  enviando: boolean;
  texto: string;
  pendiente: string;
  bloqueado?: boolean;
}) {
  return (
    <>
      <button type="submit" className="boton boton-ancho acceso-enviar" disabled={enviando || bloqueado}>
        {enviando && <span className="girando" aria-hidden="true" />}
        {enviando ? pendiente : texto}
      </button>
      <span className="oculto" role="status">{enviando ? pendiente : ''}</span>
    </>
  );
}
