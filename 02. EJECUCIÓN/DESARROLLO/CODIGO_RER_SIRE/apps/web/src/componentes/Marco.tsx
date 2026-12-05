import { NOMBRE_ROL, nombrePeriodo } from '@rer/compartido';
import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useSesion } from '../sesion';
import { Icono, type NombreIcono } from './iconos';
import { StaggeredMenu } from './StaggeredMenu';
import { Avatar, Modal } from './ui';

const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];

function SelectorPeriodo({ periodo, onElegir }: { periodo: string; onElegir: (p: string) => void }) {
  const hoy = new Date();
  const anioActual = hoy.getFullYear();
  const mesActual = hoy.getMonth() + 1;
  const anioSel = Number(periodo.slice(0, 4)) || anioActual;
  const mesSel = Number(periodo.slice(4, 6)) || mesActual;

  const [abierto, setAbierto] = useState(false);
  const [anioVista, setAnioVista] = useState(anioSel);
  const contRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAnioVista(anioSel);
  }, [anioSel]);

  useEffect(() => {
    if (!abierto) return;
    const clicAfuera = (e: MouseEvent) => {
      if (contRef.current && !contRef.current.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('mousedown', clicAfuera);
    window.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', clicAfuera);
      window.removeEventListener('keydown', tecla);
    };
  }, [abierto]);

  const elegir = (anio: number, mes: number) => {
    onElegir(`${anio}${String(mes).padStart(2, '0')}`);
    setAbierto(false);
  };

  return (
    <div className="selector-periodo" ref={contRef}>
      <span className="selector-periodo-etiqueta">Periodo de trabajo</span>
      <div className="selector-periodo-campo">
        <button
          type="button"
          className="selector-periodo-btn"
          aria-haspopup="dialog"
          aria-expanded={abierto}
          aria-label={`Periodo de trabajo: ${nombrePeriodo(periodo)}`}
          onClick={() => {
            setAnioVista(anioSel);
            setAbierto((v) => !v);
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <span>{nombrePeriodo(periodo)}</span>
          <span className="selector-periodo-flecha" aria-hidden="true">▾</span>
        </button>
        {abierto && (
          <div className="calendario-meses" role="dialog" aria-label="Elegir mes y año">
            <div className="calendario-cabecera">
              <button type="button" className="calendario-nav" aria-label="Año anterior" onClick={() => setAnioVista((a) => a - 1)}>
                <Icono nombre="flechaIzquierda" tamano={15} />
              </button>
              <strong className="calendario-anio">{anioVista}</strong>
              <button type="button" className="calendario-nav" aria-label="Año siguiente" onClick={() => setAnioVista((a) => a + 1)}>
                <Icono nombre="flechaDerecha" tamano={15} />
              </button>
            </div>
            <div className="calendario-rejilla">
              {MESES_CORTOS.map((nombre, idx) => {
                const mes = idx + 1;
                const seleccionado = anioVista === anioSel && mes === mesSel;
                const esHoy = anioVista === anioActual && mes === mesActual;
                return (
                  <button
                    key={nombre}
                    type="button"
                    className={`calendario-mes${seleccionado ? ' activo' : ''}${esHoy ? ' hoy' : ''}`}
                    aria-pressed={seleccionado}
                    onClick={() => elegir(anioVista, mes)}
                  >
                    {nombre}
                  </button>
                );
              })}
            </div>
            <div className="calendario-pie">
              <button type="button" className="calendario-hoy-btn" onClick={() => elegir(anioActual, mesActual)}>
                Ir al mes actual ({MESES_CORTOS[mesActual - 1]} {anioActual})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

type Tema = 'claro' | 'oscuro';
const CLAVE_TEMA = 'rer.tema';

export function temaInicial(): Tema {
  try {
    const t = localStorage.getItem(CLAVE_TEMA);
    if (t === 'claro' || t === 'oscuro') return t;
  } catch {
    /* almacenamiento no disponible */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro';
}

/** Modo claro u oscuro (Nielsen 7, flexibilidad): se recuerda en este navegador. */
function useTema(): [Tema, () => void] {
  const [tema, setTema] = useState<Tema>(temaInicial);
  useEffect(() => {
    document.documentElement.dataset.tema = tema;
  }, [tema]);
  const alternar = () => {
    const nuevo = tema === 'claro' ? 'oscuro' : 'claro';
    setTema(nuevo);
    try {
      localStorage.setItem(CLAVE_TEMA, nuevo);
    } catch {
      /* almacenamiento no disponible */
    }
  };
  return [tema, alternar];
}

export const ATAJOS_EMPRESAS: Array<[string, string]> = [
  ['/', 'Enfocar el buscador por RUC o razón social'],
  ['← / →', 'Moverte entre los filtros de vencimiento'],
  ['Esc', 'Limpiar la búsqueda activa o cerrar una ventana'],
  ['?', 'Abrir este panel de atajos'],
];

export const ATAJOS: Array<[string, string]> = [
  ['/', 'Buscar en la lista de comprobantes'],
  ['← / →', 'Recorrer pestañas de estado o categoría'],
  ['Esc', 'Cerrar una ventana, detalle, menú móvil o quitar la selección'],
  ['?', 'Ver estos atajos'],
];

export function Marco() {
  const { cuenta, puede, periodo, elegirPeriodo, salir } = useSesion();
  const [tema, alternarTema] = useTema();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [atajos, setAtajos] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const botonMenuRef = useRef<HTMLButtonElement>(null);
  const ubicacion = useLocation();

  // OBS-18: mostrar el selector de periodo solo en las vistas donde filtra información.
  const usaPeriodo = ubicacion.pathname === '/empresas' || ubicacion.pathname.startsWith('/empresas/');

  useEffect(() => setMenuAbierto(false), [ubicacion.pathname]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (e.key === '?' && !escribiendo) setAtajos(true);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  const enlaces: Array<{ a: string; texto: string; descripcion: string; grupo: string; icono: NombreIcono; ver: boolean }> = [
    { a: '/empresas', texto: puede('cartera.asignar') ? 'Empresas' : 'Mis empresas', descripcion: 'Cartera y periodos mensuales', grupo: 'Gestión tributaria', icono: 'empresas', ver: puede('empresas.ver') },
    { a: '/reglas', texto: 'Reglas', descripcion: 'Alertas y proveedores observados', grupo: 'Gestión tributaria', icono: 'reglas', ver: puede('empresas.ver') },
    { a: '/usuarios', texto: 'Usuarios', descripcion: 'Equipo, roles y seguridad 2FA', grupo: 'Administración', icono: 'usuarios', ver: puede('usuarios.ver') },
    { a: '/bitacora', texto: 'Bitácora', descripcion: 'Historial de auditoría', grupo: 'Administración', icono: 'bitacora', ver: puede('bitacora.ver') },
    { a: '/mi-cuenta', texto: 'Mi cuenta', descripcion: 'Contraseña y verificación 2FA', grupo: 'Cuenta', icono: 'cuenta', ver: true },
  ];

  const enlacesVisibles = enlaces.filter((e) => e.ver).map(({ a, texto, descripcion, grupo, icono }) => ({ a, texto, descripcion, grupo, icono }));

  return (
    <div className="marco">
      <a className="saltar" href="#contenido">Saltar al contenido</a>
      <StaggeredMenu
        abierto={menuAbierto}
        onCerrar={() => setMenuAbierto(false)}
        enlaces={enlacesVisibles}
        usuario={{ nombre: cuenta!.nombre, roles: cuenta!.roles.map((r) => NOMBRE_ROL[r]).join(' · ') }}
        tema={tema}
        onAlternarTema={alternarTema}
        onAbrirAtajos={() => setAtajos(true)}
        onSalir={() => setConfirmarSalida(true)}
        botonAbrirRef={botonMenuRef}
      />
      <div className="contenido">
        <header className="barra">
          <div className="barra-izquierda">
            <button
              ref={botonMenuRef}
              type="button"
              className="sm-toggle"
              title={menuAbierto ? 'Cerrar menú' : 'Menú'}
              aria-expanded={menuAbierto}
              aria-controls="menu-principal"
              aria-label={menuAbierto ? 'Cerrar menú' : 'Abrir menú'}
              onClick={() => setMenuAbierto((actual) => !actual)}
            >
              <span className="sm-hamburguesa" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </button>
            {usaPeriodo && <SelectorPeriodo periodo={periodo} onElegir={elegirPeriodo} />}
          </div>
          <div className="usuario-barra">
            <div className="usuario-info">
              <Avatar nombre={cuenta!.nombre} tamano="md" estado="ACTIVO" />
              <div className="usuario-datos">
                <strong>{cuenta!.nombre}</strong>
                <small>{cuenta!.roles.map((r) => NOMBRE_ROL[r]).join(' · ')}</small>
              </div>
            </div>
            <button type="button" className="boton boton-peligro" onClick={() => setConfirmarSalida(true)}>
              <Icono nombre="salir" tamano={16} /> Cerrar sesión
            </button>
          </div>
        </header>
        <main className="pagina" id="contenido" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      {atajos && (
        <Modal titulo="Atajos de teclado" onCerrar={() => setAtajos(false)} ancho={480}>
          {ubicacion.pathname === '/empresas' ? (
            <>
              <h3 style={{ marginTop: 0 }}>En la lista de empresas</h3>
              <table className="tabla tabla-compacta">
                <tbody>{ATAJOS_EMPRESAS.map(([tecla, texto]) => <tr key={tecla}><td className="nowrap"><kbd>{tecla}</kbd></td><td>{texto}</td></tr>)}</tbody>
              </table>
              <p className="texto-suave" style={{ marginTop: 12 }}>En revisión de comprobantes también puedes usar <kbd>/</kbd> para buscar y marcar varias filas para decidirlas a la vez.</p>
            </>
          ) : (
            <>
              <table className="tabla tabla-compacta">
                <tbody>{ATAJOS.map(([tecla, texto]) => <tr key={tecla}><td className="nowrap"><kbd>{tecla}</kbd></td><td>{texto}</td></tr>)}</tbody>
              </table>
              <p className="texto-suave" style={{ marginTop: 12 }}>En las listas de comprobantes también puedes marcar varias filas y aplicar la misma decisión de una vez.</p>
            </>
          )}
        </Modal>
      )}
      {confirmarSalida && (
        <Modal titulo="¿Cerrar sesión?" onCerrar={() => setConfirmarSalida(false)} ancho={430}>
          <p className="texto-suave" style={{ marginTop: 0 }}>
            Se cerrará tu sesión actual de <strong>{cuenta!.nombre}</strong> en RER Control. Tendrás que volver a ingresar con tu correo y contraseña.
          </p>
          <div className="acciones-modal">
            <button type="button" className="boton boton-secundario" onClick={() => setConfirmarSalida(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="boton boton-peligro"
              onClick={() => {
                setConfirmarSalida(false);
                void salir();
              }}
            >
              <Icono nombre="salir" tamano={16} /> Sí, cerrar sesión
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
