import { LIMITES, nombrePeriodo, revisarTexto, rucValido } from '@rer/compartido';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Icono } from '../componentes/iconos';
import { Aviso, Campo, Cargando, Insignia, Modal, useEnvio } from '../componentes/ui';
import { diasHasta, fecha, nombreEstado } from '../formato';
import { useSesion } from '../sesion';
import './empresas.css';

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

const DIAS_PROXIMOS = 3;
const GRUPOS = {
  vencidas: 'Vencidas',
  proximas: 'Próximas a vencer',
  enPlazo: 'En plazo',
  declaradas: 'Declaradas',
  sinFecha: 'Sin cronograma',
} as const;
type Grupo = keyof typeof GRUPOS;
type Filtro = 'todas' | 'vencidas' | 'proximas';
type Orden = 'urgencia' | 'nombre';
const porNombre = new Intl.Collator('es-PE', { sensitivity: 'base', numeric: true });

function clasificar(empresa: FilaEmpresa, dias: number | null): Grupo {
  if (empresa.periodo?.estado === 'DECLARADO') return 'declaradas';
  if (dias === null || !Number.isFinite(dias)) return 'sinFecha';
  if (dias < 0) return 'vencidas';
  return dias <= DIAS_PROXIMOS ? 'proximas' : 'enPlazo';
}

type Resultado =
  | { consulta: string; filas: FilaEmpresa[] }
  | { consulta: string; error: string };

export function Empresas() {
  const { periodo, puede, cuenta } = useSesion();
  const [estado, setEstado] = useState<'ACTIVO' | 'BAJA'>('ACTIVO');
  const [buscar, setBuscar] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [orden, setOrden] = useState<Orden>('urgencia');
  const [resultado, setResultado] = useState<Resultado>();
  const [reintento, setReintento] = useState(0);
  const [dialogo, setDialogo] = useState<'registro' | 'ayuda' | null>(null);
  const toda = puede('cartera.asignar') || puede('empresas.gestionar');
  const activos = estado === 'ACTIVO';
  const termino = buscar.trim();
  const consulta = new URLSearchParams({ estado, periodo });
  if (termino) consulta.set('buscar', termino);
  const clave = consulta.toString();
  const resultadoActual = resultado?.consulta === clave ? resultado : undefined;
  const filas = resultadoActual && 'filas' in resultadoActual ? resultadoActual.filas : undefined;
  const error = resultadoActual && 'error' in resultadoActual ? resultadoActual.error : undefined;

  useEffect(() => {
    let vigente = true;
    const espera = window.setTimeout(async () => {
      try {
        const filas = await api<FilaEmpresa[]>('GET', `/empresas?${clave}`);
        if (vigente) setResultado({ consulta: clave, filas });
      } catch (e) {
        if (vigente) setResultado({ consulta: clave, error: e instanceof Error ? e.message : 'No se pudo cargar la cartera.' });
      }
    }, termino ? 200 : 0);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [clave, termino, reintento]);

  const grupos: Record<Grupo, FilaEmpresa[]> = { vencidas: [], proximas: [], enPlazo: [], declaradas: [], sinFecha: [] };
  const ordenadas = [...(filas ?? [])].sort((a, b) => {
    const compararNombre = () => porNombre.compare(a.razonSocial, b.razonSocial);
    if (orden === 'nombre') return compararNombre();
    const fechaA = activos ? a.vencimiento ?? '9999' : a.fechaBaja ?? '';
    const fechaB = activos ? b.vencimiento ?? '9999' : b.fechaBaja ?? '';
    return (activos ? fechaA.localeCompare(fechaB) : fechaB.localeCompare(fechaA)) || compararNombre();
  });
  if (activos) {
    for (const empresa of ordenadas) {
      grupos[clasificar(empresa, empresa.vencimiento ? diasHasta(empresa.vencimiento) : null)].push(empresa);
    }
  }
  const secciones = activos
    ? (Object.entries(GRUPOS) as [Grupo, string][])
      .filter(([grupo]) => (filtro === 'todas' || filtro === grupo) && grupos[grupo].length > 0)
      .map(([grupo, titulo]) => ({ grupo, titulo, empresas: grupos[grupo] }))
    : ordenadas.length ? [{ grupo: 'bajas', titulo: 'Dadas de baja', empresas: ordenadas }] : [];
  const filtros: { valor: Filtro; texto: string; cantidad: number }[] = [
    { valor: 'todas', texto: 'Todas', cantidad: filas?.length ?? 0 },
    { valor: 'vencidas', texto: 'Vencidas', cantidad: grupos.vencidas.length },
    { valor: 'proximas', texto: 'Próximas a vencer', cantidad: grupos.proximas.length },
  ];
  const sinTitular = activos ? ordenadas.filter((f) => !f.titular).length : 0;
  const sinAbrir = activos ? ordenadas.filter((f) => !f.periodo).length : 0;

  function cambiarEstado(nuevo: 'ACTIVO' | 'BAJA') {
    setEstado(nuevo);
    setFiltro('todas');
  }

  return (
    <section className="cartera" aria-labelledby="cartera-titulo">
      <header className="cartera-encabezado">
        <div>
          <h1 id="cartera-titulo">{toda ? 'Empresas' : 'Mis empresas'}</h1>
          <p className="cartera-periodo">{nombrePeriodo(periodo)}
            {filas && <> · {filas.length} {filas.length === 1 ? 'empresa' : 'empresas'}</>}
          </p>
        </div>
        {puede('empresas.gestionar') && (
          <button type="button" className="boton cartera-registrar" onClick={() => setDialogo('registro')}>
            <Icono nombre="mas" /> Registrar empresa
          </button>
        )}
      </header>

      {activos && (
        <div className="cartera-resumen" role="group" aria-label="Filtrar por vencimiento">
          {filtros.map(({ valor, texto, cantidad }) => (
            <button type="button" key={valor} aria-pressed={filtro === valor} aria-controls="cartera-resultados"
              onClick={() => setFiltro(valor)}>
              <span className="cartera-filtro-etiqueta">
                {valor !== 'todas' && <span className={`cartera-punto cartera-punto-${valor}`} aria-hidden="true" />}
                {texto}
              </span>
              {filas && <span className="cartera-filtro-cantidad"><span className="cartera-filtro-separador">· </span>{cantidad}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="cartera-controles">
        {toda && (
          <div className="cartera-estados" role="group" aria-label="Estado de la empresa">
            <button type="button" aria-pressed={activos} onClick={() => cambiarEstado('ACTIVO')}>Activas</button>
            <button type="button" aria-pressed={!activos} onClick={() => cambiarEstado('BAJA')}>Dadas de baja</button>
          </div>
        )}
        <div className="buscador cartera-buscador">
          <Icono nombre="buscar" />
          <input type="search" placeholder="Buscar por RUC o razón social" value={buscar}
            onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar por RUC o razón social" />
        </div>
        <select className="cartera-orden" aria-label="Ordenar empresas" value={orden}
          onChange={(e) => setOrden(e.target.value === 'nombre' ? 'nombre' : 'urgencia')}>
          <option value="urgencia">{activos ? 'Más urgentes primero' : 'Bajas más recientes'}</option>
          <option value="nombre">Razón social (A–Z)</option>
        </select>
        <button type="button" className="enlace cartera-ayuda" onClick={() => setDialogo('ayuda')}>
          <Icono nombre="ayuda" /> Ayuda
        </button>
      </div>

      {toda && (sinTitular > 0 || sinAbrir > 0) && (
        <Aviso tipo="atencion">
          {sinTitular > 0 && <>{sinTitular} {sinTitular === 1 ? 'empresa no tiene' : 'empresas no tienen'} titular. </>}
          {sinAbrir > 0 && <>{sinAbrir} sin el mes de {nombrePeriodo(periodo).toLowerCase()} abierto.</>}
        </Aviso>
      )}

      <div id="cartera-resultados" className="cartera-resultados" aria-busy={!resultadoActual}>
        {error ? (
          <>
            <Aviso tipo="error">{error}</Aviso>
            <button type="button" className="boton boton-secundario" onClick={() => {
              setResultado(undefined);
              setReintento((actual) => actual + 1);
            }}>Reintentar</button>
          </>
        ) : !filas ? <Cargando texto="Cargando empresas…" /> : secciones.length === 0 ? (
          <div className="vacio" role="status">
            <strong>{termino || filtro !== 'todas' ? 'No hay empresas con estos filtros.'
              : !activos ? 'No hay empresas dadas de baja.'
                : toda ? 'Todavía no hay empresas activas.' : 'Todavía no tienes empresas asignadas.'}</strong>
            {(termino || filtro !== 'todas') && <button type="button" className="enlace" onClick={() => {
              setBuscar('');
              setFiltro('todas');
            }}>Limpiar filtros</button>}
            {!toda && !termino && filtro === 'todas' && <span>Pide al contador que te asigne tu cartera.</span>}
          </div>
        ) : (
          <>
            <span className="oculto" role="status">{secciones.reduce((suma, sec) => suma + sec.empresas.length, 0)} en la lista</span>
            {secciones.map(({ grupo, titulo, empresas }) => (
              <section key={grupo} className="cartera-grupo" aria-labelledby={`cartera-${grupo}`}>
                <h2 id={`cartera-${grupo}`}>{titulo} ({empresas.length})</h2>
                <ul className="cartera-lista" role="list">
                  {empresas.map((empresa) => <EmpresaEnCartera key={empresa.id} empresa={empresa} usuarioId={cuenta?.id} />)}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>

      {dialogo === 'registro' && <RegistrarEmpresa onCerrar={() => setDialogo(null)} />}
      {dialogo === 'ayuda' && (
        <Modal titulo="Ayuda sobre empresas" onCerrar={() => setDialogo(null)}>
          <p>El selector de periodo cambia los vencimientos y los estados del mes que aparecen en la cartera.</p>
          <p><strong>Vencidas</strong> reúne los plazos que ya pasaron. <strong>Próximas a vencer</strong> reúne los que vencen hoy o en los siguientes {DIAS_PROXIMOS} días. Los periodos declarados aparecen en su propio grupo.</p>
          <p>Busca por RUC o razón social, ordena dentro de cada grupo y abre <strong>Ver empresa</strong> para consultar la ficha.</p>
          <div className="acciones-modal"><button type="button" className="boton" onClick={() => setDialogo(null)}>Entendido</button></div>
        </Modal>
      )}
    </section>
  );
}

function EmpresaEnCartera({ empresa: f, usuarioId }: { empresa: FilaEmpresa; usuarioId?: string }) {
  const dias = f.vencimiento ? diasHasta(f.vencimiento) : null;
  const grupo = clasificar(f, dias);
  return (
    <li className={`cartera-empresa${f.estado === 'BAJA' ? ' cartera-empresa-baja' : ''}`}>
      <div className="cartera-identidad">
        <strong>{f.razonSocial}</strong>
        <span>RUC {f.ruc}</span>
      </div>
      <dl className="cartera-datos">
        <div className="cartera-titular">
          <dt>Titular</dt>
          <dd>{f.titular?.nombre ?? <span className="texto-alerta">Sin titular</span>}
            {f.titular?.usuarioId === usuarioId && f.titular && <span className="etiqueta-yo">tú</span>}
          </dd>
          {f.apoyo && <>
            <dt>Apoyo temporal</dt>
            <dd>{f.apoyo.nombre}{f.apoyo.usuarioId === usuarioId && <span className="etiqueta-yo">tú</span>}</dd>
          </>}
        </div>
        {f.estado === 'BAJA' ? (
          <div className="cartera-fechas"><dt>Fecha de baja</dt><dd>{fecha(f.fechaBaja)}</dd></div>
        ) : (
          <>
            <div className="cartera-fechas">
              <dt>Vencimiento</dt>
              <dd>{f.vencimiento ? <time dateTime={f.vencimiento.slice(0, 10)}>{fecha(f.vencimiento)}</time> : 'Sin cronograma'}</dd>
              {dias !== null && Number.isFinite(dias) && grupo !== 'declaradas' && (
                <dd className={`cartera-plazo cartera-plazo-${grupo}`}>
                  {dias < 0 ? `Venció hace ${-dias} ${dias === -1 ? 'día' : 'días'}`
                    : dias === 0 ? 'Vence hoy' : dias === 1 ? 'Falta 1 día' : `Faltan ${dias} días`}
                </dd>
              )}
            </div>
            <div className="cartera-estado-mes">
              <dt>Estado del mes</dt>
              <dd>{f.periodo ? <Insignia estado={f.periodo.estado} texto={nombreEstado(f.periodo.estado)} /> : 'Sin abrir'}</dd>
            </div>
          </>
        )}
        <div className="cartera-sire">
          <dt>SIRE</dt>
          <dd>{f.credencial ? <span className="ok" title={`Registradas el ${fecha(f.credencial.registradaEn)} por ${f.credencial.registradaPor}`}>Configuradas</span> : 'Sin configurar'}</dd>
        </div>
      </dl>
      <Link className="cartera-ver" to={`/empresas/${f.id}`} aria-label={`Ver empresa: ${f.razonSocial}`}>
        Ver empresa <Icono nombre="flechaDerecha" />
      </Link>
    </li>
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
  const consulta = useEnvio();
  const [datosConsultados, setDatosConsultados] = useState<{ estado: string | null; condicion: string | null } | null>(null);
  const rucMal = ruc.length === 11 && !rucValido(ruc) ? 'RUC no válido: revisa los 11 dígitos' : undefined;
  const razonMal = razonSocial.trim() ? revisarTexto(razonSocial) ?? undefined : undefined;
  const domicilioMal = domicilioFiscal.trim() ? revisarTexto(domicilioFiscal) ?? undefined : undefined;

  return (
    <Modal titulo="Registrar empresa RER" onCerrar={onCerrar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ id: string }>('POST', '/empresas', { ruc, razonSocial, domicilioFiscal }));
        if (r) navegar(`/empresas/${r.id}`);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="RUC" error={rucMal ?? error?.errorDe('ruc')}>
          <input className="mono" inputMode="numeric" maxLength={11} value={ruc} disabled={consulta.enviando}
            onChange={(e) => {
              setRuc(e.target.value.replace(/\D/g, ''));
              if (datosConsultados) { setRazon(''); setDomicilio(''); setDatosConsultados(null); }
              consulta.limpiar();
            }} required autoFocus />
        </Campo>
        <button type="button" className="boton boton-secundario consulta-ruc" disabled={!rucValido(ruc) || consulta.enviando || enviando}
          onClick={async () => {
            const datos = await consulta.enviar(() => api<{ razonSocial: string; domicilioFiscal: string; estado: string | null; condicion: string | null }>('GET', `/empresas/consulta-ruc/${ruc}`));
            if (datos) {
              setRazon(datos.razonSocial);
              setDomicilio(datos.domicilioFiscal);
              setDatosConsultados(datos);
            }
          }}><Icono nombre="buscar" /> {consulta.enviando ? 'Consultando…' : 'Consultar RUC'}</button>
        {consulta.error && <Aviso tipo="error">{consulta.error.message}</Aviso>}
        {datosConsultados && <Aviso tipo="info">Consulta realizada. Estado: {datosConsultados.estado || 'No disponible'} · Condición: {datosConsultados.condicion || 'No disponible'}. Revisa los datos antes de registrar.</Aviso>}
        <Campo etiqueta="Razón social" error={razonMal ?? error?.errorDe('razonSocial')} ayuda={`${razonSocial.length} de ${LIMITES.razonSocial} caracteres`}>
          <input value={razonSocial} onChange={(e) => setRazon(e.target.value)} maxLength={LIMITES.razonSocial} disabled={consulta.enviando} required />
        </Campo>
        <Campo etiqueta="Domicilio fiscal (opcional)" error={domicilioMal ?? error?.errorDe('domicilioFiscal')} ayuda={`${domicilioFiscal.length} de ${LIMITES.domicilioFiscal} caracteres`}>
          <input value={domicilioFiscal} onChange={(e) => setDomicilio(e.target.value)} maxLength={LIMITES.domicilioFiscal} disabled={consulta.enviando} />
        </Campo>
        <p className="texto-suave">Régimen: RER (Renta 1.5 %). Después de registrarla, asígnale un practicante titular.</p>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || consulta.enviando || !rucValido(ruc) || !razonSocial.trim() || !!razonMal || !!domicilioMal}>Registrar</button>
        </div>
      </form>
    </Modal>
  );
}
