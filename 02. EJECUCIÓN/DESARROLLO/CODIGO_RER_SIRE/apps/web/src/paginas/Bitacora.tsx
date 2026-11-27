import { useEffect, useState } from 'react';
import { api } from '../api';
import { Cargando } from '../componentes/ui';
import { nombrePeriodo } from '@rer/compartido';
import { EVENTOS, fechaHora, nombreEstado } from '../formato';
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

function resumen(e: Evento): string {
  const d = e.detalle;
  const partes: string[] = [];
  if (typeof d.documento === 'string') partes.push(`${d.documento}${typeof d.ruc === 'string' && d.ruc ? ` · RUC ${d.ruc}` : ''}${d.total !== undefined ? ` · S/ ${Number(d.total).toFixed(2)}` : ''}`);
  if (typeof d.codigo === 'string' && typeof d.version === 'number') partes.push(`Regla ${d.codigo} v${d.version}`);
  if (typeof d.motivo === 'string') partes.push(d.motivo);
  if (typeof d.anio_mes === 'string') partes.push(nombrePeriodo(d.anio_mes));
  if (typeof d.desde === 'string' && typeof d.hacia === 'string') partes.push(`${estadoDe(d.desde)} → ${estadoDe(d.hacia)}`);
  if (typeof d.campo === 'string') partes.push(`${d.campo}: «${d.anterior ?? '—'}» → «${d.nuevo ?? '—'}»`);
  if (typeof d.rol === 'string') partes.push(`Rol ${d.rol}`);
  if (typeof d.tipo === 'string') partes.push(d.tipo === 'TITULAR' ? 'Titular' : 'Apoyo');
  if (typeof d.nuevos === 'number') partes.push(`${d.nuevos} nuevos, ${d.se_mantienen} se mantienen, ${d.excluidos_sire} excluidos en SIRE`);
  if (typeof d.alertas === 'number') partes.push(`${d.alertas} ${d.alertas === 1 ? 'alerta' : 'alertas'}`);
  if (typeof d.condicion === 'string') partes.push(`RUC ${d.ruc} · ${d.condicion}`);
  if (typeof d.mensaje === 'string') partes.push(d.mensaje);
  if (typeof d.permiso === 'string') partes.push(`Permiso que faltó: ${d.permiso}`);
  if (typeof d.correo === 'string' && e.categoria === 'ACCESO') partes.push(d.correo);
  return partes.join(' · ');
}

export function Bitacora() {
  const { puede } = useSesion();
  const [categoria, setCategoria] = useState('');
  const [lista, setLista] = useState<Evento[] | null>(null);
  useEffect(() => {
    setLista(null);
    const q = new URLSearchParams({ limite: '200' });
    if (categoria) q.set('categoria', categoria);
    api<Evento[]>('GET', `/bitacora?${q}`).then(setLista).catch(() => setLista([]));
  }, [categoria]);

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Bitácora</h1>
          <p className="texto-suave">{puede('usuarios.ver') ? 'Todo lo que pasó en el sistema, del más reciente al más antiguo.' : 'Tus acciones en el sistema.'} No se puede editar ni borrar.</p>
        </div>
      </div>
      <div className="filtros">
        <div className="pestanas" role="tablist">
          {Object.entries(CATEGORIAS).map(([valor, texto]) => (
            <button key={valor} type="button" role="tab" aria-selected={categoria === valor} onClick={() => setCategoria(valor)}>{texto}</button>
          ))}
        </div>
      </div>
      {!lista ? <Cargando /> : lista.length === 0 ? <p className="vacio">Sin eventos.</p> : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead><tr><th>Fecha y hora</th><th>Usuario</th><th>Evento</th><th>Empresa</th><th>Detalle</th></tr></thead>
            <tbody>
              {lista.map((e) => (
                <tr key={e.id} className={e.evento === 'ACCION_DENEGADA' || e.evento === 'CUENTA_BLOQUEADA' || e.evento === 'REFRESCO_REUTILIZADO' ? 'fila-alerta' : ''}>
                  <td className="nowrap">{fechaHora(e.fechaHora)}</td>
                  <td>{e.usuario}</td>
                  <td>{EVENTOS[e.evento] ?? e.evento}</td>
                  <td>{e.razonSocial ?? (e.ruc ? e.ruc : '—')}</td>
                  <td className="texto-suave">{resumen(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
