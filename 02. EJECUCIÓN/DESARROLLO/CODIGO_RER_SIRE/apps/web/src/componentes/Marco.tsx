import { NOMBRE_ROL, nombrePeriodo } from '@rer/compartido';
import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useSesion } from '../sesion';
import { Icono, type NombreIcono } from './iconos';
import { StaggeredMenu } from './StaggeredMenu';
import { Avatar, Modal } from './ui';

function mesesRecientes(): string[] {
  const hoy = new Date();
  const lista: string[] = [];
  for (let i = 0; i < 13; i++) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    lista.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return lista;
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
  const meses = mesesRecientes();
  if (!meses.includes(periodo)) meses.push(periodo);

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
              <span className="sm-toggle-texto">{menuAbierto ? 'Cerrar' : 'Menú'}</span>
            </button>
            {usaPeriodo && (
              <label className="selector-periodo">
                <span>Periodo de trabajo</span>
                <select value={periodo} aria-label="Periodo de trabajo" onChange={(e) => elegirPeriodo(e.target.value)}>
                  {meses.map((m) => (
                    <option key={m} value={m}>
                      {nombrePeriodo(m)}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
