import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Icono } from '../componentes/iconos';
import { Cargando, PaginacionTabla, TextoContenible } from '../componentes/ui';
import { nombrePeriodo } from '@rer/compartido';
import { EVENTOS, fechaHora, navegarPestanas, nombreEstado, normalizarTexto, useTitulo } from '../formato';
import { useSesion } from '../sesion';

interface Evento {
  id: number;
  fechaHora: string;
  categoria: string;
  evento: string;
  detalle: Record<string, unknown>;
  ip: string | null;
  usuario: string;
  ruc: string | null;
  razonSocial: string | null;
}

const CATEGORIAS: Record<string, string> = {
  '': 'Todas',
  ACCESO: 'Accesos',
  SEGURIDAD: 'Seguridad',
  EMPRESA: 'Empresas',
  ASIGNACION: 'Cartera',
  ESTADO: 'Estados del mes',
  INGESTA: 'Cargas',
  REVISION: 'Revisión',
  ELIMINACION: 'Eliminaciones',
  REGLA: 'Reglas',
  LIQUIDACION: 'Liquidación',
  EXPORTACION: 'Exportaciones',
};

const ESTADO_COMPROBANTE: Record<string, string> = { POR_REVISAR: 'Por revisar', CONTABILIZADA: 'Contabilizada', EXCLUIDA: 'Excluida' };
const estadoDe = (x: string) => ESTADO_COMPROBANTE[x] ?? nombreEstado(x);

const rucLegible = (ruc: unknown) => (typeof ruc === 'string' && ruc.trim() && !['0', '-'].includes(ruc.trim()) ? ruc.trim() : '');

function resumen(e: Evento): string {
  const d = e.detalle;
  const partes: string[] = [];
  if (typeof d.documento === 'string') {
    const rucDoc = rucLegible(d.ruc);
    partes.push(`${d.documento}${rucDoc ? ` · RUC ${rucDoc}` : ''}${d.total !== undefined ? ` · S/ ${Number(d.total).toFixed(2)}` : ''}`);
  }
  if (typeof d.codigo === 'string' && typeof d.version === 'number') partes.push(`Regla ${d.codigo} v${d.version}`);
  if (typeof d.motivo === 'string') partes.push(d.motivo);
  if (typeof d.anio_mes === 'string') partes.push(nombrePeriodo(d.anio_mes));
  if (typeof d.desde === 'string' && typeof d.hacia === 'string') partes.push(`${estadoDe(d.desde)} → ${estadoDe(d.hacia)}`);
  if (typeof d.campo === 'string') partes.push(`${d.campo}: «${d.anterior ?? '—'}» → «${d.nuevo ?? '—'}»`);
  if (typeof d.rol === 'string') partes.push(`Rol ${d.rol}`);
  if (typeof d.tipo === 'string') partes.push(d.tipo === 'TITULAR' ? 'Titular' : 'Apoyo');
  if (typeof d.nuevos === 'number') partes.push(`${d.nuevos} nuevos, ${d.se_mantienen} se mantienen, ${d.excluidos_sire} excluidos en SIRE`);
  if (typeof d.alertas === 'number') partes.push(`${d.alertas} ${d.alertas === 1 ? 'alerta' : 'alertas'}`);
  if (typeof d.condicion === 'string') {
    const rucObs = rucLegible(d.ruc);
    partes.push(`${rucObs ? `RUC ${rucObs} · ` : ''}${d.condicion}`);
  }
  if (typeof d.mensaje === 'string') partes.push(d.mensaje);
  if (typeof d.permiso === 'string') partes.push(`Permiso que faltó: ${d.permiso}`);
  if (typeof d.correo === 'string' && e.categoria === 'ACCESO') partes.push(d.correo);
  return partes.join(' · ');
}

export function Bitacora() {
  const { puede } = useSesion();
  const [categoria, setCategoria] = useState('');
  const [lista, setLista] = useState<Evento[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [usuarioFiltro, setUsuarioFiltro] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(25);

  useTitulo('Bitácora');

  useEffect(() => {
    setLista(null);
    const q = new URLSearchParams({ limite: '200' });
    if (categoria) q.set('categoria', categoria);
    api<Evento[]>('GET', `/bitacora?${q}`).then(setLista).catch(() => setLista([]));
    setPagina(1);
  }, [categoria]);

  const usuarios = useMemo(() => {
    if (!lista) return [];
    return [...new Set(lista.map((e) => e.usuario).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  }, [lista]);

  const filtrada = useMemo(() => {
    if (!lista) return [];
    const q = normalizarTexto(buscar);
    return lista.filter((e) => {
      if (usuarioFiltro && e.usuario !== usuarioFiltro) return false;
      const fechaIso = e.fechaHora.slice(0, 10);
      if (desde && fechaIso < desde) return false;
      if (hasta && fechaIso > hasta) return false;
      if (q) {
        const texto = normalizarTexto(`${e.usuario} ${EVENTOS[e.evento] ?? e.evento} ${e.razonSocial ?? ''} ${e.ruc ?? ''} ${resumen(e)}`);
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [lista, buscar, usuarioFiltro, desde, hasta]);

  const totalPaginas = Math.max(1, Math.ceil(filtrada.length / porPagina));
  const paginaSegura = Math.min(pagina, totalPaginas);
  const visibles = filtrada.slice((paginaSegura - 1) * porPagina, paginaSegura * porPagina);
  const hayFiltros = Boolean(buscar.trim() || usuarioFiltro || desde || hasta);

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Bitácora</h1>
          <p className="texto-suave">{puede('usuarios.ver') ? 'Todo lo que pasó en el sistema, del más reciente al más antiguo.' : 'Tus acciones en el sistema.'} No se puede editar ni borrar.</p>
        </div>
      </div>
      <div className="filtros">
        <div className="pestanas" role="tablist" aria-label="Categorías de bitácora"
          onKeyDown={(e) => navegarPestanas(e, Object.keys(CATEGORIAS), categoria, setCategoria)}>
          {Object.entries(CATEGORIAS).map(([valor, texto]) => (
            <button key={valor} type="button" role="tab" aria-selected={categoria === valor} onClick={() => setCategoria(valor)}>{texto}</button>
          ))}
        </div>
      </div>
      <div className="filtros">
        <label className="buscador">
          <Icono nombre="buscar" tamano={16} />
          <input type="search" placeholder="Buscar usuario, evento, empresa o detalle" aria-label="Buscar en la bitácora"
            value={buscar} onChange={(e) => { setBuscar(e.target.value); setPagina(1); }} />
        </label>
        {usuarios.length > 1 && (
          <select aria-label="Filtrar por usuario" value={usuarioFiltro} onChange={(e) => { setUsuarioFiltro(e.target.value); setPagina(1); }}>
            <option value="">Todos los usuarios</option>
            {usuarios.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        )}
        <input type="date" aria-label="Desde la fecha" value={desde} onChange={(e) => { setDesde(e.target.value); setPagina(1); }} style={{ width: 'auto' }} />
        <input type="date" aria-label="Hasta la fecha" value={hasta} onChange={(e) => { setHasta(e.target.value); setPagina(1); }} style={{ width: 'auto' }} />
        {hayFiltros && (
          <button type="button" className="enlace" onClick={() => { setBuscar(''); setUsuarioFiltro(''); setDesde(''); setHasta(''); setPagina(1); }}>
            Limpiar filtros
          </button>
        )}
      </div>
      {!lista ? <Cargando /> : filtrada.length === 0 ? (
        <p className="vacio">{hayFiltros ? 'Ningún evento coincide con los filtros.' : 'Sin eventos.'}</p>
      ) : (
        <>
          <div className="tabla-contenedor" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
            <table className="tabla tabla-adaptable" style={{ tableLayout: 'fixed', width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: '18%', position: 'sticky', top: 0, zIndex: 1 }}>Fecha y hora</th>
                  <th style={{ width: '16%', position: 'sticky', top: 0, zIndex: 1 }}>Usuario</th>
                  <th style={{ width: '18%', position: 'sticky', top: 0, zIndex: 1 }}>Evento</th>
                  <th style={{ width: '19%', position: 'sticky', top: 0, zIndex: 1 }}>Empresa</th>
                  <th style={{ width: '29%', position: 'sticky', top: 0, zIndex: 1 }}>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((e) => {
                  const empresaTexto = e.razonSocial ?? (e.ruc ? e.ruc : '—');
                  const detalleTexto = resumen(e);
                  return (
                    <tr key={e.id} className={e.evento === 'ACCION_DENEGADA' || e.evento === 'CUENTA_BLOQUEADA' || e.evento === 'REFRESCO_REUTILIZADO' ? 'fila-alerta' : ''}>
                      <td data-etiqueta="Fecha y hora" style={{ whiteSpace: 'normal', fontVariantNumeric: 'tabular-nums' }}>{fechaHora(e.fechaHora)}</td>
                      <td data-etiqueta="Usuario" style={{ overflowWrap: 'anywhere' }}>{e.usuario}</td>
                      <td data-principal="true">{EVENTOS[e.evento] ?? e.evento}</td>
                      <td data-etiqueta="Empresa" style={{ overflowWrap: 'anywhere' }}>
                        {empresaTexto === '—' ? '—' : <TextoContenible texto={empresaTexto} max={70} />}
                      </td>
                      <td className="texto-suave" data-etiqueta="Detalle" style={{ overflowWrap: 'anywhere' }}>
                        {detalleTexto ? <TextoContenible texto={detalleTexto} max={120} /> : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginacionTabla
            pagina={paginaSegura}
            totalPaginas={totalPaginas}
            totalFilas={filtrada.length}
            porPagina={porPagina}
            opciones={[10, 20, 25]}
            onCambiarPagina={setPagina}
            onCambiarPorPagina={setPorPagina}
          />
        </>
      )}
    </>
  );
}
