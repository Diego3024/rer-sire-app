import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Icono } from './iconos';

// Avisos emergentes (Nielsen 1 y 3): confirman lo que pasó sin tapar el trabajo y, cuando se puede, ofrecen «Deshacer».

type TipoAviso = 'exito' | 'error' | 'info';
interface AvisoEmergente {
  id: number;
  tipo: TipoAviso;
  texto: string;
  accion?: { etiqueta: string; hacer: () => void | Promise<void> };
}

const Contexto = createContext<(a: Omit<AvisoEmergente, 'id'>) => void>(() => {});

export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<AvisoEmergente[]>([]);
  const siguiente = useRef(1);
  const quitar = useCallback((id: number) => setAvisos((l) => l.filter((a) => a.id !== id)), []);
  const avisar = useCallback((a: Omit<AvisoEmergente, 'id'>) => {
    const id = siguiente.current++;
    setAvisos((l) => [...l.slice(-2), { ...a, id }]);
    window.setTimeout(() => quitar(id), a.accion ? 10_000 : 6_000);
  }, [quitar]);

  return (
    <Contexto.Provider value={avisar}>
      {children}
      <div className="avisos-emergentes" role="status" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso-emergente aviso-emergente-${a.tipo}`}>
            <Icono nombre={a.tipo === 'error' ? 'alerta' : a.tipo === 'exito' ? 'check' : 'info'} />
            <span>{a.texto}</span>
            {a.accion && (
              <button type="button" className="aviso-accion" onClick={async () => { quitar(a.id); await a.accion!.hacer(); }}>
                <Icono nombre="deshacer" tamano={16} /> {a.accion.etiqueta}
              </button>
            )}
            <button type="button" className="boton-icono" aria-label="Cerrar aviso" onClick={() => quitar(a.id)}><Icono nombre="x" tamano={16} /></button>
          </div>
        ))}
      </div>
    </Contexto.Provider>
  );
}

export const useAvisos = () => useContext(Contexto);
