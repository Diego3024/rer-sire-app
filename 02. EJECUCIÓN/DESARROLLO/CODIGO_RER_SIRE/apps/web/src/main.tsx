import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { ProveedorAvisos } from './componentes/avisos';
import { Marco, temaInicial } from './componentes/Marco';
import { Cargando, Vacio } from './componentes/ui';
import { useTitulo } from './formato';
import { Bitacora } from './paginas/Bitacora';
import { ListaComprobantes } from './paginas/Comprobantes';
import { Empresa } from './paginas/Empresa';
import { Empresas } from './paginas/Empresas';
import { Ingreso } from './paginas/Ingreso';
import { Liquidacion } from './paginas/Liquidacion';
import { MiCuenta } from './paginas/MiCuenta';
import { Recuperar, Restablecer } from './paginas/Recuperacion';
import { Reglas } from './paginas/Reglas';
import { Usuarios } from './paginas/Usuarios';
import { ProveedorSesion, useSesion } from './sesion';
import './estilos.css';

// OBS-11: página explícita «No encontrada» para direcciones inexistentes en lugar de redirigir sin aviso.
function PaginaNoEncontrada() {
  useTitulo('Página no encontrada');
  return (
    <Vacio icono="alerta" titulo="Página no encontrada">
      <p style={{ margin: '4px 0 12px' }}>La dirección que abriste no existe o no está disponible.</p>
      <Link className="boton boton-secundario" to="/empresas">Volver a Empresas</Link>
    </Vacio>
  );
}

function Rutas() {
  const { cuenta, cargando, puede } = useSesion();
  if (cargando) return <Cargando texto="Abriendo RER Control…" />;
  if (!cuenta) {
    return (
      <Routes>
        <Route path="/recuperar" element={<Recuperar />} />
        <Route path="/restablecer" element={<Restablecer />} />
        <Route path="*" element={<Ingreso />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route path="/" element={<Navigate to="/empresas" replace />} />
        <Route path="/ingreso" element={<Navigate to="/empresas" replace />} />
        <Route path="/recuperar" element={<Navigate to="/empresas" replace />} />
        <Route path="/restablecer" element={<Navigate to="/empresas" replace />} />
        <Route path="/empresas" element={<Empresas />} />
        <Route path="/empresas/:id" element={<Empresa />} />
        <Route path="/empresas/:id/comprobantes/:registro" element={<ListaComprobantes />} />
        <Route path="/empresas/:id/comprobantes/:registro/tabla-tributaria" element={<ListaComprobantes modoTablaTributaria />} />
        <Route path="/empresas/:id/liquidacion" element={<Liquidacion />} />
        {puede('empresas.ver') && <Route path="/reglas" element={<Reglas />} />}
        {puede('usuarios.ver') && <Route path="/usuarios" element={<Usuarios />} />}
        {puede('bitacora.ver') && <Route path="/bitacora" element={<Bitacora />} />}
        <Route path="/mi-cuenta" element={<MiCuenta />} />
        <Route path="*" element={<PaginaNoEncontrada />} />
      </Route>
    </Routes>
  );
}

document.documentElement.dataset.tema = temaInicial();

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorSesion>
        <ProveedorAvisos>
          <Rutas />
        </ProveedorAvisos>
      </ProveedorSesion>
    </BrowserRouter>
  </StrictMode>,
);
