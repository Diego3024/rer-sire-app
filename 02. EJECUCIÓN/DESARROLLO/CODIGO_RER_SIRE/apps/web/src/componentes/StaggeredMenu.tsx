import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { Icono, type NombreIcono } from './iconos';
import { Avatar } from './ui';
import './staggered-menu.css';

export interface ItemMenu {
  a: string;
  texto: string;
  descripcion?: string;
  grupo?: string;
  icono: NombreIcono;
}

interface PropsStaggeredMenu {
  abierto: boolean;
  onCerrar: () => void;
  enlaces: ItemMenu[];
  usuario?: { nombre: string; roles: string };
  tema: 'claro' | 'oscuro';
  onAlternarTema: () => void;
  onAbrirAtajos: () => void;
  onSalir: () => void;
  botonAbrirRef: React.RefObject<HTMLButtonElement | null>;
}

/**
 * Menú lateral deslizable estilo shadcn/ui Sidebar con secciones agrupadas,
 * descripciones breves y perfil de usuario en el pie.
 */
export function StaggeredMenu({
  abierto,
  onCerrar,
  enlaces,
  usuario,
  tema,
  onAlternarTema,
  onAbrirAtajos,
  onSalir,
  botonAbrirRef,
}: PropsStaggeredMenu) {
  const panelRef = useRef<HTMLElement>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => cerrarRef.current?.focus(), 140);

    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCerrar();
        botonAbrirRef.current?.focus();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = anterior;
      window.removeEventListener('keydown', tecla);
    };
  }, [abierto, onCerrar, botonAbrirRef]);

  // Agrupar enlaces manteniendo el orden original
  const grupos: Array<{ nombre: string; items: Array<ItemMenu & { idx: number }> }> = [];
  enlaces.forEach((item, idx) => {
    const nombre = item.grupo ?? 'Navegación';
    let g = grupos.find((x) => x.nombre === nombre);
    if (!g) {
      g = { nombre, items: [] };
      grupos.push(g);
    }
    g.items.push({ ...item, idx });
  });

  return (
    <div
      id="menu-principal"
      className={`sm-raiz${abierto ? ' sm-abierto' : ''}`}
      aria-hidden={!abierto}
    >
      <div className="sm-fondo" onClick={onCerrar} aria-hidden="true" />
      <div className="sm-precapa sm-precapa-1" aria-hidden="true" />
      <div className="sm-precapa sm-precapa-2" aria-hidden="true" />

      <aside
        ref={panelRef}
        className="sm-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Menú principal"
      >
        <div className="sm-cabecera">
          <div className="sm-marca">
            <img className="sm-logo-img" src="/logo-vertice.png" alt="Vértice Contable" width={36} height={36} />
            <div>
              <strong>Vértice Contable</strong>
              <small>RER Control · Estudio Contable</small>
            </div>
          </div>
          <button
            ref={cerrarRef}
            type="button"
            className="sm-cerrar"
            onClick={() => {
              onCerrar();
              botonAbrirRef.current?.focus();
            }}
            aria-label="Cerrar menú"
            tabIndex={abierto ? 0 : -1}
          >
            <Icono nombre="x" tamano={17} />
          </button>
        </div>

        <nav className="sm-nav" aria-label="Navegación principal">
          {grupos.map((g) => (
            <div key={g.nombre} className="sm-grupo">
              <span className="sm-grupo-titulo">{g.nombre}</span>
              <ul className="sm-lista">
                {g.items.map((item) => (
                  <li key={item.a} className="sm-item" style={{ '--sm-i': item.idx } as React.CSSProperties}>
                    <NavLink
                      to={item.a}
                      className={({ isActive }) => `sm-enlace${isActive ? ' active' : ''}`}
                      onClick={onCerrar}
                      tabIndex={abierto ? 0 : -1}
                    >
                      <span className="sm-icono-caja" aria-hidden="true">
                        <Icono nombre={item.icono} tamano={17} className="sm-icono" />
                      </span>
                      <span className="sm-enlace-cuerpo">
                        <span className="sm-texto">{item.texto}</span>
                        {item.descripcion && <small className="sm-desc">{item.descripcion}</small>}
                      </span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sm-pie" style={{ '--sm-i': enlaces.length } as React.CSSProperties}>
          <span className="sm-grupo-titulo">Preferencias</span>
          <div className="sm-pie-acciones">
            <button
              type="button"
              className="sm-accion"
              onClick={onAlternarTema}
              aria-pressed={tema === 'oscuro'}
              tabIndex={abierto ? 0 : -1}
            >
              <Icono nombre={tema === 'oscuro' ? 'sol' : 'luna'} tamano={16} />
              <span>{tema === 'oscuro' ? 'Modo claro' : 'Modo oscuro'}</span>
            </button>
            <button
              type="button"
              className="sm-accion"
              onClick={() => {
                onCerrar();
                onAbrirAtajos();
              }}
              tabIndex={abierto ? 0 : -1}
            >
              <Icono nombre="teclado" tamano={16} />
              <span>Atajos de teclado</span>
            </button>
          </div>

          {usuario && (
            <div className="sm-usuario-pie">
              <div className="sm-usuario-datos">
                <Avatar nombre={usuario.nombre} tamano="sm" estado="ACTIVO" />
                <div className="sm-usuario-texto">
                  <strong>{usuario.nombre}</strong>
                  <small>{usuario.roles}</small>
                </div>
              </div>
              <button
                type="button"
                className="sm-salir-ico"
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                onClick={() => {
                  onCerrar();
                  onSalir();
                }}
                tabIndex={abierto ? 0 : -1}
              >
                <Icono nombre="salir" tamano={16} />
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
