import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ErrorApi } from '../api';
import { Icono, type NombreIcono } from './iconos';

const ENFOCABLES = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function Modal({
  titulo,
  onCerrar,
  children,
  ancho = 520,
  confirmarDescarte = false,
}: {
  titulo: string;
  onCerrar: () => void;
  children: ReactNode;
  ancho?: number;
  confirmarDescarte?: boolean;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const onCerrarRef = useRef(onCerrar);
  const confirmarRef = useRef(confirmarDescarte);
  onCerrarRef.current = onCerrar;
  confirmarRef.current = confirmarDescarte;

  const intentarCerrar = () => {
    if (confirmarRef.current && !window.confirm('Tienes datos escritos sin guardar. ¿Deseas descartarlos?')) return;
    onCerrarRef.current();
  };

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    // H-16: retener el foco del teclado (Tab / Shift+Tab) dentro del diálogo activo; Escape cierra el superior.
    const tecla = (e: KeyboardEvent) => {
      const abiertas = document.querySelectorAll('.modal');
      if (abiertas[abiertas.length - 1] !== caja.current) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        intentarCerrar();
        return;
      }

      if (e.key === 'Tab' && caja.current) {
        const nodos = Array.from(caja.current.querySelectorAll<HTMLElement>(ENFOCABLES))
          .filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (nodos.length === 0) {
          e.preventDefault();
          return;
        }
        const primero = nodos[0];
        const ultimo = nodos[nodos.length - 1];
        const actual = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!actual || !caja.current.contains(actual) || actual === primero) {
            e.preventDefault();
            ultimo.focus();
          }
        } else if (!actual || !caja.current.contains(actual) || actual === ultimo) {
          e.preventDefault();
          primero.focus();
        }
      }
    };

    window.addEventListener('keydown', tecla);
    if (!caja.current?.contains(document.activeElement)) {
      const destino =
        caja.current?.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(.boton-icono):not(:disabled)') ??
        caja.current?.querySelector<HTMLElement>(ENFOCABLES);
      destino?.focus();
    }
    return () => {
      window.removeEventListener('keydown', tecla);
      anterior?.focus?.();
    };
  }, []);

  return (
    <div className="modal-fondo" onMouseDown={(e) => e.target === e.currentTarget && intentarCerrar()}>
      <div ref={caja} className="modal" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: ancho }}>
        <div className="modal-cabecera">
          <h2>{titulo}</h2>
          <button type="button" className="boton-icono" onClick={intentarCerrar} aria-label="Cerrar">
            <Icono nombre="x" />
          </button>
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
      {error ? <span className="campo-error" role="alert">{error}</span> : ayuda ? <span className="campo-ayuda">{ayuda}</span> : null}
    </label>
  );
}

export function Aviso({ tipo = 'info', titulo, children }: { tipo?: 'info' | 'error' | 'exito' | 'atencion'; titulo?: string; children: ReactNode }) {
  const icono: NombreIcono = tipo === 'error' || tipo === 'atencion' ? 'alerta' : tipo === 'exito' ? 'checkCirculo' : 'info';
  return (
    <div className={`aviso aviso-${tipo}${titulo ? ' aviso-con-titulo' : ''}`} role={tipo === 'error' ? 'alert' : 'status'}>
      <Icono nombre={icono} className="aviso-icono" />
      <div className="aviso-cuerpo">
        {titulo && <div className="aviso-titulo">{titulo}</div>}
        <div className="aviso-descripcion">{children}</div>
      </div>
    </div>
  );
}

const TONOS_AVATAR = ['azul', 'indigo', 'teal', 'slate', 'ambar'] as const;

function inicialesDe(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[1][0]}`.toUpperCase();
}

function tonoDe(nombre: string): (typeof TONOS_AVATAR)[number] {
  let h = 0;
  for (let i = 0; i < nombre.length; i++) h = (h * 31 + nombre.charCodeAt(i)) >>> 0;
  return TONOS_AVATAR[h % TONOS_AVATAR.length];
}

/** Avatar estilo shadcn/ui con iniciales, paleta sobria determinista e indicador de estado opcional. */
export function Avatar({
  nombre,
  tamano = 'md',
  estado,
}: {
  nombre: string;
  tamano?: 'sm' | 'md' | 'lg';
  estado?: 'ACTIVO' | 'INACTIVO';
}) {
  return (
    <span className={`avatar avatar-${tamano} avatar-tono-${tonoDe(nombre)}`} aria-hidden="true">
      <span className="avatar-iniciales">{inicialesDe(nombre)}</span>
      {estado && <span className={`avatar-estado ${estado === 'ACTIVO' ? 'activo' : 'inactivo'}`} />}
    </span>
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
  return (
    <span className={`insignia insignia-${COLOR_ESTADO[estado] ?? 'gris'}`}>
      <span className="insignia-punto" aria-hidden="true" />
      {texto}
    </span>
  );
}

/** Genera la secuencia compacta de páginas (p. ej. [1, 2, 3, '…', 10]) al estilo Untitled UI. */
function rangoPaginas(actual: number, total: number): Array<number | '…'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const res: Array<number | '…'> = [1];
  const ini = Math.max(2, actual - 1);
  const fin = Math.min(total - 1, actual + 1);
  if (ini > 2) res.push('…');
  for (let p = ini; p <= fin; p++) res.push(p);
  if (fin < total - 1) res.push('…');
  res.push(total);
  return res;
}

const ESCALA_FILAS = [10, 25, 50, 100, 200];

/** Calcula opciones de filas por página según el tamaño real de la lista (hasta `maximo`). */
function opcionesSegunTotal(totalFilas: number, porPagina: number, maximo = 200): number[] {
  const escala = ESCALA_FILAS.filter((n) => n <= maximo);
  const lista: number[] = [];
  for (let i = 0; i < escala.length; i++) {
    const n = escala[i];
    if (i === 0 || escala[i - 1] < totalFilas) lista.push(n);
  }
  if (!lista.includes(porPagina)) lista.push(porPagina);
  return lista.sort((a, b) => a - b);
}

/** Paginación estilo Untitled UI: ← Anterior | 1 2 3 … N | Filas | Siguiente → */
export function PaginacionTabla({
  pagina,
  totalPaginas,
  totalFilas,
  porPagina,
  opciones,
  maxPorPagina = 200,
  onCambiarPagina,
  onCambiarPorPagina,
  etiquetaFilas = 'Filas',
}: {
  pagina: number;
  totalPaginas: number;
  totalFilas: number;
  porPagina: number;
  opciones?: number[];
  maxPorPagina?: number;
  onCambiarPagina: (p: number) => void;
  onCambiarPorPagina: (n: number) => void;
  etiquetaFilas?: string;
}) {
  const paginas = rangoPaginas(pagina, totalPaginas);
  const inicio = totalFilas === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const fin = Math.min(pagina * porPagina, totalFilas);
  const opcionesVisibles = opciones ?? opcionesSegunTotal(totalFilas, porPagina, maxPorPagina);
  return (
    <nav className="uui-paginacion" aria-label="Paginación de tabla">
      <button
        type="button"
        className="uui-pag-nav"
        disabled={pagina <= 1}
        onClick={() => onCambiarPagina(pagina - 1)}
      >
        <Icono nombre="flechaIzquierda" tamano={15} />
        <span>Anterior</span>
      </button>

      <div className="uui-pag-centro">
        <div className="uui-pag-numeros" role="group" aria-label="Páginas">
          {paginas.map((item, idx) =>
            item === '…' ? (
              <span key={`e-${idx}`} className="uui-pag-elipsis" aria-hidden="true">…</span>
            ) : (
              <button
                key={item}
                type="button"
                className={`uui-pag-num${item === pagina ? ' activa' : ''}`}
                aria-current={item === pagina ? 'page' : undefined}
                onClick={() => onCambiarPagina(item)}
              >
                {item}
              </button>
            ),
          )}
        </div>
        <span className="uui-pag-meta">{inicio}–{fin} de {totalFilas}</span>
        <label className="uui-pag-tamano">
          <span>{etiquetaFilas}</span>
          <select
            value={porPagina}
            aria-label={`${etiquetaFilas} por página`}
            onChange={(e) => {
              onCambiarPorPagina(Number(e.target.value));
              onCambiarPagina(1);
            }}
          >
            {opcionesVisibles.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      <button
        type="button"
        className="uui-pag-nav"
        disabled={pagina >= totalPaginas}
        onClick={() => onCambiarPagina(pagina + 1)}
      >
        <span>Siguiente</span>
        <Icono nombre="flechaDerecha" tamano={15} />
      </button>
    </nav>
  );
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

/** Ayuda contextual (H-08, OBS-13): se alinea dentro de la ventana si está cerca del borde derecho. */
export function Ayuda({ titulo, etiqueta, children }: { titulo: string; etiqueta?: string; children: ReactNode }) {
  const [abierta, setAbierta] = useState(false);
  const [derecha, setDerecha] = useState(false);
  const id = useId();
  const caja = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!abierta) return;
    const medir = () => {
      const rect = caja.current?.getBoundingClientRect();
      if (!rect) return;
      setDerecha(rect.left + 370 > window.innerWidth);
    };
    medir();
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierta(false);
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierta(false);
    window.addEventListener('resize', medir);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('resize', medir);
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierta]);

  return (
    <span className="ayuda" ref={caja}>
      <button
        type="button"
        className={`ayuda-boton${etiqueta ? ' ayuda-boton-etiqueta' : ''}`}
        aria-expanded={abierta}
        aria-controls={id}
        aria-label={etiqueta ? undefined : `Ayuda: ${titulo}`}
        onClick={() => setAbierta(!abierta)}
      >
        <Icono nombre="ayuda" tamano={16} />
        {etiqueta && <span>{etiqueta}</span>}
      </button>
      {abierta && (
        <span id={id} role="note" className={`ayuda-globo${derecha ? ' ayuda-globo-derecha' : ''}`}>
          <strong>{titulo}</strong>
          {children}
        </span>
      )}
    </span>
  );
}

/** Contención de textos muy largos o sin espacios con opción de ver completo (H-01, H-06). */
export function TextoContenible({ texto, max = 95 }: { texto: string | null | undefined; max?: number }) {
  const [expandido, setExpandido] = useState(false);
  const limpio = texto?.trim() ?? '';
  if (!limpio) return <span>—</span>;
  if (limpio.length <= max) return <span style={{ overflowWrap: 'anywhere' }}>{limpio}</span>;
  return (
    <span style={{ overflowWrap: 'anywhere' }}>
      {expandido ? limpio : `${limpio.slice(0, max)}…`}{' '}
      <button type="button" className="enlace" onClick={() => setExpandido((v) => !v)}>
        {expandido ? 'Ver menos' : 'Ver completo'}
      </button>
    </span>
  );
}

/** Estado vacío que dice qué hacer a continuación. */
export function Vacio({ icono = 'documento', titulo, children }: { icono?: NombreIcono; titulo: string; children?: ReactNode }) {
  return (
    <div className="vacio" role="status">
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
