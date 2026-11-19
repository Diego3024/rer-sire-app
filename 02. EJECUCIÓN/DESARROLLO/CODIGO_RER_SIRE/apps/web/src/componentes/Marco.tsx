import { NOMBRE_ROL, nombrePeriodo } from '@rer/compartido';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSesion } from '../sesion';
import { Icono, type NombreIcono } from './iconos';
import { Modal } from './ui';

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

export const ATAJOS: Array<[string, string]> = [
  ['/', 'Buscar en la lista de comprobantes'],
  ['Esc', 'Cerrar una ventana o quitar la selección'],
  ['?', 'Ver estos atajos'],
];

export function Marco() {
  const { cuenta, puede, periodo, elegirPeriodo, salir } = useSesion();
  const [tema, alternarTema] = useTema();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [atajos, setAtajos] = useState(false);
  const ubicacion = useLocation();
  const meses = mesesRecientes();
  if (!meses.includes(periodo)) meses.push(periodo);

  useEffect(() => setMenuAbierto(false), [ubicacion.pathname]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (e.key === '?' && !escribiendo) setAtajos(true);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  const enlaces: Array<{ a: string; texto: string; icono: NombreIcono; ver: boolean }> = [
    { a: '/empresas', texto: puede('cartera.asignar') ? 'Empresas' : 'Mis empresas', icono: 'empresas', ver: puede('empresas.ver') },
    { a: '/reglas', texto: 'Reglas', icono: 'reglas', ver: puede('empresas.ver') },
    { a: '/usuarios', texto: 'Usuarios', icono: 'usuarios', ver: puede('usuarios.ver') },
    { a: '/bitacora', texto: 'Bitácora', icono: 'bitacora', ver: puede('bitacora.ver') },
    { a: '/mi-cuenta', texto: 'Mi cuenta', icono: 'cuenta', ver: true },
  ];

  return (
    <div className="marco">
      <a className="saltar" href="#contenido">Saltar al contenido</a>
      <aside className={`lateral${menuAbierto ? ' abierto' : ''}`}>
        <div className="lateral-cabecera">
          <div className="marca">
            <span className="marca-logo">RER</span>
            <div>
              <strong>RER Control</strong>
              <small>Estudio Contable ABC</small>
            </div>
          </div>
          <button type="button" className="boton-icono boton-menu" aria-expanded={menuAbierto} aria-controls="menu-principal" aria-label="Menú" onClick={() => setMenuAbierto(!menuAbierto)}>
            <Icono nombre={menuAbierto ? 'x' : 'menu'} tamano={22} />
          </button>
        </div>
        <nav id="menu-principal" aria-label="Menú principal">
          {enlaces.filter((e) => e.ver).map((e) => (
            <NavLink key={e.a} to={e.a}><Icono nombre={e.icono} /> {e.texto}</NavLink>
          ))}
        </nav>
        <div className="lateral-pie">
          <button type="button" className="lateral-boton" onClick={alternarTema} aria-pressed={tema === 'oscuro'}>
            <Icono nombre={tema === 'oscuro' ? 'sol' : 'luna'} /> {tema === 'oscuro' ? 'Modo claro' : 'Modo oscuro'}
          </button>
          <button type="button" className="lateral-boton" onClick={() => setAtajos(true)}>
            <Icono nombre="teclado" /> Atajos de teclado
          </button>
        </div>
      </aside>
      <div className="contenido">
        <header className="barra">
          <label className="selector-periodo">
            <span>Periodo</span>
            <select value={periodo} onChange={(e) => elegirPeriodo(e.target.value)}>
              {meses.map((m) => (
                <option key={m} value={m}>
                  {nombrePeriodo(m)}
                </option>
              ))}
            </select>
          </label>
          <div className="usuario-barra">
            <span className="avatar" aria-hidden="true">{cuenta!.nombre.split(' ').slice(0, 2).map((p) => p[0]).join('')}</span>
            <div>
              <strong>{cuenta!.nombre}</strong>
              <small>{cuenta!.roles.map((r) => NOMBRE_ROL[r]).join(' · ')}</small>
            </div>
            <button type="button" className="boton boton-secundario" onClick={() => salir()}><Icono nombre="salir" tamano={16} /> Cerrar sesión</button>
          </div>
        </header>
        <main className="pagina" id="contenido" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      {atajos && (
        <Modal titulo="Atajos de teclado" onCerrar={() => setAtajos(false)} ancho={440}>
          <table className="tabla tabla-compacta">
            <tbody>{ATAJOS.map(([tecla, texto]) => <tr key={tecla}><td><kbd>{tecla}</kbd></td><td>{texto}</td></tr>)}</tbody>
          </table>
          <p className="texto-suave">En las listas también puedes marcar varios comprobantes y aplicar la misma decisión de una vez.</p>
        </Modal>
      )}
    </div>
  );
}
