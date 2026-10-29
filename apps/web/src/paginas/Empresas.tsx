import { nombrePeriodo, rucValido } from '@rer/compartido';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Aviso, Campo, Cargando, Insignia, Modal, useEnvio } from '../componentes/ui';
import { diasHasta, fecha, nombreEstado } from '../formato';
import { useSesion } from '../sesion';

export interface Persona {
  asignacionId: string;
  usuarioId: string;
  nombre: string;
}

interface FilaEmpresa {
  id: string;
  ruc: string;
  razonSocial: string;
  estado: 'ACTIVO' | 'BAJA';
  fechaBaja: string | null;
  titular: Persona | null;
  apoyo: Persona | null;
  credencial: { registradaEn: string; registradaPor: string } | null;
  periodo: { id: string; estado: string } | null;
  vencimiento: string | null;
}

export function Empresas() {
  const { periodo, puede, cuenta } = useSesion();
  const [estado, setEstado] = useState<'ACTIVO' | 'BAJA'>('ACTIVO');
  const [buscar, setBuscar] = useState('');
  const [filas, setFilas] = useState<FilaEmpresa[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const toda = puede('cartera.asignar') || puede('empresas.gestionar');

  const cargar = useCallback(() => {
    const q = new URLSearchParams({ estado, periodo });
    if (buscar.trim()) q.set('buscar', buscar.trim());
    api<FilaEmpresa[]>('GET', `/empresas?${q}`).then(setFilas).catch((e) => setError(e.message));
  }, [estado, periodo, buscar]);

  useEffect(() => {
    const t = window.setTimeout(cargar, 200);
    return () => window.clearTimeout(t);
  }, [cargar]);

  const sinTitular = filas?.filter((f) => f.estado === 'ACTIVO' && !f.titular).length ?? 0;
  const sinAbrir = filas?.filter((f) => f.estado === 'ACTIVO' && !f.periodo).length ?? 0;

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>{toda ? 'Empresas' : 'Mis empresas'}</h1>
          <p className="texto-suave">{nombrePeriodo(periodo)} · {filas ? `${filas.length} ${filas.length === 1 ? 'empresa' : 'empresas'}` : '…'}</p>
        </div>
        {puede('empresas.gestionar') && <button type="button" className="boton" onClick={() => setRegistrando(true)}>Registrar empresa</button>}
      </div>

      <div className="filtros">
        {toda && (
          <div className="pestanas" role="tablist">
            <button type="button" role="tab" aria-selected={estado === 'ACTIVO'} onClick={() => setEstado('ACTIVO')}>Activas</button>
            <button type="button" role="tab" aria-selected={estado === 'BAJA'} onClick={() => setEstado('BAJA')}>Dadas de baja</button>
          </div>
        )}
        <input type="search" placeholder="Buscar por RUC o razón social" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar empresa" />
      </div>

      {estado === 'ACTIVO' && toda && (sinTitular > 0 || sinAbrir > 0) && (
        <Aviso tipo="atencion">
          {sinTitular > 0 && <>{sinTitular} {sinTitular === 1 ? 'empresa no tiene' : 'empresas no tienen'} titular. </>}
          {sinAbrir > 0 && <>{sinAbrir} sin el mes de {nombrePeriodo(periodo).toLowerCase()} abierto.</>}
        </Aviso>
      )}
      {error && <Aviso tipo="error">{error}</Aviso>}

      {!filas ? <Cargando /> : filas.length === 0 ? (
        <p className="vacio">{toda ? 'No hay empresas con ese filtro.' : 'Todavía no tienes empresas asignadas. Pide al contador que te asigne tu cartera.'}</p>
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <th>RUC</th>
                <th>Razón social</th>
                <th>Titular</th>
                <th>Apoyo temporal</th>
                {estado === 'ACTIVO' ? <><th>Estado del mes</th><th>Vence</th></> : <th>Fecha de baja</th>}
                <th>SIRE</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td className="mono">{f.ruc}</td>
                  <td><Link to={`/empresas/${f.id}`}>{f.razonSocial}</Link></td>
                  <td>{f.titular ? <>{f.titular.nombre}{f.titular.usuarioId === cuenta?.id && <span className="etiqueta-yo">tú</span>}</> : <span className="texto-alerta">Sin titular</span>}</td>
                  <td>{f.apoyo ? <>{f.apoyo.nombre}{f.apoyo.usuarioId === cuenta?.id && <span className="etiqueta-yo">tú</span>}</> : '—'}</td>
                  {estado === 'ACTIVO' ? (
                    <>
                      <td>{f.periodo ? <Insignia estado={f.periodo.estado} texto={nombreEstado(f.periodo.estado)} /> : <span className="texto-suave">Sin abrir</span>}</td>
                      <td><Vencimiento fecha={f.vencimiento} estado={f.periodo?.estado} /></td>
                    </>
                  ) : <td>{fecha(f.fechaBaja)}</td>}
                  <td>{f.credencial ? <span className="ok" title={`Registradas el ${fecha(f.credencial.registradaEn)} por ${f.credencial.registradaPor}`}>Configuradas</span> : <span className="texto-suave">Sin configurar</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {registrando && <RegistrarEmpresa onCerrar={() => setRegistrando(false)} />}
    </>
  );
}

export function Vencimiento({ fecha: f, estado }: { fecha: string | null; estado?: string }) {
  if (!f) return <span className="texto-suave">Sin cronograma</span>;
  const dias = diasHasta(f);
  const cerrado = estado === 'DECLARADO';
  const clase = cerrado ? '' : dias < 0 ? 'texto-alerta' : dias <= 3 ? 'texto-atencion' : '';
  const detalle = cerrado ? '' : dias < 0 ? ` · venció hace ${-dias} d` : dias === 0 ? ' · vence hoy' : ` · faltan ${dias} d`;
  return <span className={clase}>{fecha(f)}{detalle}</span>;
}

function RegistrarEmpresa({ onCerrar }: { onCerrar: () => void }) {
  const navegar = useNavigate();
  const [ruc, setRuc] = useState('');
  const [razonSocial, setRazon] = useState('');
  const [domicilioFiscal, setDomicilio] = useState('');
  const { enviando, error, enviar } = useEnvio();
  const rucMal = ruc.length === 11 && !rucValido(ruc) ? 'RUC no válido: revisa los 11 dígitos' : undefined;

  return (
    <Modal titulo="Registrar empresa RER" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ id: string }>('POST', '/empresas', { ruc, razonSocial, domicilioFiscal }));
        if (r) navegar(`/empresas/${r.id}`);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="RUC" error={rucMal ?? error?.errorDe('ruc')}>
          <input className="mono" inputMode="numeric" maxLength={11} value={ruc} onChange={(e) => setRuc(e.target.value.replace(/\D/g, ''))} required autoFocus />
        </Campo>
        <Campo etiqueta="Razón social" error={error?.errorDe('razonSocial')}>
          <input value={razonSocial} onChange={(e) => setRazon(e.target.value)} maxLength={200} required />
        </Campo>
        <Campo etiqueta="Domicilio fiscal (opcional)">
          <input value={domicilioFiscal} onChange={(e) => setDomicilio(e.target.value)} maxLength={250} />
        </Campo>
        <p className="texto-suave">Régimen: RER (Renta 1.5 %). Después de registrarla, asígnale un practicante titular.</p>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !rucValido(ruc) || !razonSocial.trim()}>Registrar</button>
        </div>
      </form>
    </Modal>
  );
}
