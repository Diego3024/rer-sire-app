import { NOMBRE_ROL, nombrePeriodo } from '@rer/compartido';
import { NavLink, Outlet } from 'react-router-dom';
import { useSesion } from '../sesion';

function mesesRecientes(): string[] {
  const hoy = new Date();
  const lista: string[] = [];
  for (let i = 0; i < 13; i++) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    lista.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return lista;
}

export function Marco() {
  const { cuenta, puede, periodo, elegirPeriodo, salir } = useSesion();
  const meses = mesesRecientes();
  if (!meses.includes(periodo)) meses.push(periodo);

  return (
    <div className="marco">
      <aside className="lateral">
        <div className="marca">
          <span className="marca-logo">RER</span>
          <div>
            <strong>RER Control</strong>
            <small>Estudio Contable ABC</small>
          </div>
        </div>
        <nav>
          {puede('empresas.ver') && <NavLink to="/empresas">{puede('cartera.asignar') ? 'Empresas' : 'Mis empresas'}</NavLink>}
          {puede('usuarios.ver') && <NavLink to="/usuarios">Usuarios</NavLink>}
          {puede('bitacora.ver') && <NavLink to="/bitacora">Bitácora</NavLink>}
          <NavLink to="/mi-cuenta">Mi cuenta</NavLink>
        </nav>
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
            <div>
              <strong>{cuenta!.nombre}</strong>
              <small>{cuenta!.roles.map((r) => NOMBRE_ROL[r]).join(' · ')}</small>
            </div>
            <button type="button" className="boton boton-secundario" onClick={() => salir()}>Cerrar sesión</button>
          </div>
        </header>
        <main className="pagina">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
