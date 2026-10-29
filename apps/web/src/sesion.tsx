import { periodoAAbrir, type Permiso, type Rol } from '@rer/compartido';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { alTerminar, api, fijarToken, refrescar } from './api';

export interface Cuenta {
  id: string;
  nombre: string;
  correo: string;
  roles: Rol[];
  permisos: Permiso[];
  totpActivo: boolean;
  exigeSegundoFactor: boolean;
}

interface Sesion {
  cuenta: Cuenta | null;
  cargando: boolean;
  aviso: string | null;
  periodo: string;
  elegirPeriodo: (p: string) => void;
  puede: (p: Permiso) => boolean;
  iniciar: (tokenAcceso: string, cuenta: Cuenta) => void;
  salir: (aviso?: string) => Promise<void>;
  recargarCuenta: () => Promise<void>;
}

const ContextoSesion = createContext<Sesion | null>(null);
const INACTIVIDAD_MS = 30 * 60_000;
const CLAVE_PERIODO = 'rer.periodo';

function periodoGuardado(): string {
  try {
    const p = localStorage.getItem(CLAVE_PERIODO);
    if (p && /^\d{6}$/.test(p)) return p;
  } catch {
    /* almacenamiento no disponible */
  }
  return periodoAAbrir(new Date());
}

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [cuenta, setCuenta] = useState<Cuenta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState(periodoGuardado);
  const ultimaActividad = useRef(Date.now());

  const terminar = useCallback((mensaje?: string) => {
    fijarToken(null);
    setCuenta(null);
    setAviso(mensaje ?? null);
  }, []);

  useEffect(() => {
    alTerminar(() => terminar('Tu sesión terminó. Vuelve a ingresar.'));
    refrescar<{ cuenta: Cuenta }>()
      .then((d) => setCuenta(d.cuenta))
      .catch(() => setCuenta(null))
      .finally(() => setCargando(false));
  }, [terminar]);

  const salir = useCallback(async (mensaje?: string) => {
    await api('DELETE', '/sesiones/actual').catch(() => undefined);
    terminar(mensaje);
  }, [terminar]);

  // F-07: 30 minutos sin actividad cierran la sesión.
  useEffect(() => {
    if (!cuenta) return;
    const marcar = () => {
      ultimaActividad.current = Date.now();
    };
    const eventos = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    eventos.forEach((e) => window.addEventListener(e, marcar, { passive: true }));
    const reloj = window.setInterval(() => {
      if (Date.now() - ultimaActividad.current > INACTIVIDAD_MS) void salir('Cerramos tu sesión por 30 minutos sin actividad.');
    }, 30_000);
    return () => {
      eventos.forEach((e) => window.removeEventListener(e, marcar));
      window.clearInterval(reloj);
    };
  }, [cuenta, salir]);

  const valor = useMemo<Sesion>(() => ({
    cuenta,
    cargando,
    aviso,
    periodo,
    elegirPeriodo: (p) => {
      setPeriodo(p);
      try {
        localStorage.setItem(CLAVE_PERIODO, p);
      } catch {
        /* almacenamiento no disponible */
      }
    },
    puede: (p) => !!cuenta?.permisos.includes(p),
    iniciar: (token, c) => {
      fijarToken(token);
      ultimaActividad.current = Date.now();
      setAviso(null);
      setCuenta(c);
    },
    salir,
    recargarCuenta: async () => setCuenta(await api<Cuenta>('GET', '/mi-cuenta')),
  }), [cuenta, cargando, aviso, periodo, salir]);

  return <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>;
}

export function useSesion(): Sesion {
  const s = useContext(ContextoSesion);
  if (!s) throw new Error('useSesion fuera de ProveedorSesion');
  return s;
}
