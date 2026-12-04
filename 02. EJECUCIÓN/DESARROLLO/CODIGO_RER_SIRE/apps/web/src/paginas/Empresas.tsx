import { LIMITES, nombrePeriodo, revisarTexto, rucValido } from '@rer/compartido';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Icono } from '../componentes/iconos';
import { Avatar, Aviso, Ayuda, Campo, Cargando, Modal, PaginacionTabla, useEnvio } from '../componentes/ui';
import { diasHasta, fecha, navegarPestanas, nombreEstado, useTitulo } from '../formato';
import { useSesion } from '../sesion';
import './empresas.css';

export const CLAVE_VOLVER_EMPRESAS = 'rer.cartera.volver';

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
// Terminología unificada: «Mes sin abrir» en filtro, grupo, tarjeta y ayuda.
const GRUPOS = {
  vencidas: 'Vencidas',
  proximas: 'Próximas a vencer',
  sinAbrir: 'Mes sin abrir',
  enPlazo: 'En plazo',
  declaradas: 'Declaradas',
  sinFecha: 'Sin cronograma',
} as const;
type Grupo = keyof typeof GRUPOS;
type Filtro = 'todas' | 'vencidas' | 'proximas' | 'sinAbrir';
type Orden = 'urgencia' | 'nombre';
const porNombre = new Intl.Collator('es-PE', { sensitivity: 'base', numeric: true });

const DETALLE_ESTADO_MES: Record<string, { avance: number; tarea: string; significado: string; tono: string }> = {
  SIN_ABRIR: {
    avance: 0,
    tarea: 'Falta abrir el mes',
    significado: 'El periodo aún no se ha abierto para esta empresa. Entra a la ficha para abrirlo y comenzar la carga.',
    tono: 'gris',
  },
  PENDIENTE: {
    avance: 25,
    tarea: 'Cargar y revisar comprobantes',
    significado: 'El mes está abierto. Falta descargar o importar los comprobantes de SIRE y revisar compras y ventas.',
    tono: 'azul',
  },
  PROCESADO_CON_OBSERVACIONES: {
    avance: 45,
    tarea: 'Resolver observaciones del mes',
    significado: 'Hay comprobantes con alertas o diferencias pendientes de resolver antes de enviar a revisión.',
    tono: 'ambar',
  },
  EN_REVISION_HUMANA: {
    avance: 70,
    tarea: 'En validación del contador',
    significado: 'La revisión se envió al contador para contrastar la liquidación del FV 621 y validar el periodo.',
    tono: 'azul',
  },
  VALIDADO: {
    avance: 90,
    tarea: 'Listo para declarar en SUNAT',
    significado: 'El contador validó la liquidación. Solo falta presentar el formulario en SUNAT y registrar la declaración.',
    tono: 'verde',
  },
  DECLARADO: {
    avance: 100,
    tarea: 'Declaración registrada',
    significado: 'El periodo ya fue declarado ante SUNAT y quedó cerrado en modo solo lectura.',
    tono: 'verde',
  },
};

function clasificar(empresa: FilaEmpresa, dias: number | null): Grupo {
  if (empresa.periodo?.estado === 'DECLARADO') return 'declaradas';
  if (dias === null || !Number.isFinite(dias)) return 'sinFecha';
  if (!empresa.periodo) return 'sinAbrir';
  if (dias < 0) return 'vencidas';
  return dias <= DIAS_PROXIMOS ? 'proximas' : 'enPlazo';
}

type Resultado =
  | { consulta: string; filas: FilaEmpresa[] }
  | { consulta: string; error: string };

export function Empresas() {
  const { periodo, puede, cuenta } = useSesion();
  const ubicacion = useLocation();
  const [parametros, setParametros] = useSearchParams();

  const toda = puede('cartera.asignar') || puede('empresas.gestionar');
  // H-07: conservar estado, filtro, orden y búsqueda en la URL
  const estado: 'ACTIVO' | 'BAJA' = toda && parametros.get('estado') === 'BAJA' ? 'BAJA' : 'ACTIVO';
  const filtroParam = parametros.get('filtro');
  const filtro: Filtro =
    filtroParam === 'vencidas' || filtroParam === 'proximas' || filtroParam === 'sinAbrir' ? filtroParam : 'todas';
  const orden: Orden = parametros.get('orden') === 'nombre' ? 'nombre' : 'urgencia';
  const [buscar, setBuscar] = useState(() => parametros.get('q') ?? '');

  useTitulo(toda ? 'Empresas' : 'Mis empresas');

  const actualizarParametros = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(parametros);
    for (const [k, v] of Object.entries(cambios)) {
      if (!v) p.delete(k);
      else p.set(k, v);
    }
    setParametros(p, { replace: true });
  };

  useEffect(() => {
    try {
      sessionStorage.setItem(CLAVE_VOLVER_EMPRESAS, `${ubicacion.pathname}${ubicacion.search}`);
    } catch {
      /* almacenamiento no disponible */
    }
  }, [ubicacion.pathname, ubicacion.search]);

  useEffect(() => {
    const limpio = buscar.replace(/\s+/g, ' ').trim();
    if (limpio === (parametros.get('q') ?? '')) return;
    const t = window.setTimeout(() => actualizarParametros({ q: limpio || null }), 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscar]);

  const [resultado, setResultado] = useState<Resultado>();
  const [totalCartera, setTotalCartera] = useState<number | null>(null);
  const [reintento, setReintento] = useState(0);
  const [dialogo, setDialogo] = useState<'registro' | 'ayuda' | null>(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const buscadorRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPagina(1);
  }, [periodo, estado, filtro, buscar, orden]);

  // Atajos de teclado en la lista de empresas: «/» enfoca el buscador y «Esc» limpia la búsqueda.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (e.key === '/' && !escribiendo && !dialogo) {
        e.preventDefault();
        buscadorRef.current?.focus();
      } else if (e.key === 'Escape' && !dialogo && document.activeElement === buscadorRef.current && buscar) {
        e.preventDefault();
        setBuscar('');
        actualizarParametros({ q: null });
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialogo, buscar]);

  const activos = estado === 'ACTIVO';
  // H-19: colapsar espacios repetidos
  const termino = buscar.replace(/\s+/g, ' ').trim();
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
        const lista = await api<FilaEmpresa[]>('GET', `/empresas?${clave}`);
        if (!vigente) return;
        if (!termino) setTotalCartera(lista.length);
        setResultado({ consulta: clave, filas: lista });
      } catch (e) {
        if (vigente) setResultado({ consulta: clave, error: e instanceof Error ? e.message : 'No se pudo cargar la cartera.' });
      }
    }, termino ? 200 : 0);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [clave, termino, reintento]);

  useEffect(() => {
    if (totalCartera !== null || !termino) return;
    const base = new URLSearchParams({ estado, periodo }).toString();
    api<FilaEmpresa[]>('GET', `/empresas?${base}`).then((l) => setTotalCartera(l.length)).catch(() => undefined);
  }, [estado, periodo, termino, totalCartera]);

  const grupos: Record<Grupo, FilaEmpresa[]> = { vencidas: [], proximas: [], sinAbrir: [], enPlazo: [], declaradas: [], sinFecha: [] };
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
  const empresasVisibles = activos
    ? (filtro === 'todas' ? ordenadas : grupos[filtro])
    : ordenadas;

  const visibles = empresasVisibles.length;
  const totalPaginas = Math.max(1, Math.ceil(visibles / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);
  const empresasPagina = empresasVisibles.slice((paginaActual - 1) * porPagina, paginaActual * porPagina);
  const totalBase = totalCartera ?? filas?.length ?? 0;

  const filtros: { valor: Filtro; texto: string; cantidad: number }[] = [
    { valor: 'todas', texto: 'Todas', cantidad: filas?.length ?? 0 },
    { valor: 'vencidas', texto: 'Vencidas', cantidad: grupos.vencidas.length },
    { valor: 'proximas', texto: 'Próximas a vencer', cantidad: grupos.proximas.length },
    { valor: 'sinAbrir', texto: 'Mes sin abrir', cantidad: grupos.sinAbrir.length },
  ];
  const etiquetasFiltro: Record<Filtro, string> = {
    todas: 'Todas',
    vencidas: 'Vencidas',
    proximas: 'Próximas a vencer',
    sinAbrir: 'Mes sin abrir',
  };
  const sinTitular = activos ? ordenadas.filter((f) => !f.titular).length : 0;
  const sinAbrir = activos ? ordenadas.filter((f) => !f.periodo).length : 0;
  const hayFiltrosActivos = Boolean(termino || filtro !== 'todas' || !activos);
  const nombreMesActual = nombrePeriodo(periodo);

  function cambiarEstado(nuevo: 'ACTIVO' | 'BAJA') {
    setTotalCartera(null);
    actualizarParametros({ estado: nuevo === 'BAJA' ? 'BAJA' : null, filtro: null });
  }

  const rutaActual = `${ubicacion.pathname}${ubicacion.search}`;

  return (
    <section className="cartera" aria-labelledby="cartera-titulo">
      <header className="cartera-encabezado">
        <div className="cartera-titulo-bloque">
          <h1 id="cartera-titulo">{toda ? 'Empresas' : 'Mis empresas'}</h1>
          <div className="cartera-meta">
            <span className="cartera-meta-periodo">{nombreMesActual}</span>
            {filas && (
              <span className="cartera-meta-conteo">
                {termino || filtro !== 'todas'
                  ? `${visibles} de ${totalBase} ${totalBase === 1 ? 'empresa' : 'empresas'}`
                  : `${filas.length} ${filas.length === 1 ? 'empresa' : 'empresas'}`}
              </span>
            )}
          </div>
        </div>
        <div className="cartera-encabezado-acciones">
          <button type="button" className="boton boton-secundario cartera-ayuda-btn" onClick={() => setDialogo('ayuda')}>
            <Icono nombre="ayuda" tamano={16} /> Ayuda
          </button>
          {puede('empresas.gestionar') && (
            <button type="button" className="boton cartera-registrar" onClick={() => setDialogo('registro')}>
              <Icono nombre="mas" tamano={16} /> Registrar empresa
            </button>
          )}
        </div>
      </header>

      {toda && (sinTitular > 0 || sinAbrir > 0) && (
        <div className="cartera-alerta-shadcn" role="status">
          <div className="cartera-alerta-texto">
            <Icono nombre="alerta" tamano={16} />
            <span>
              {sinTitular > 0 && <>{sinTitular} {sinTitular === 1 ? 'empresa no tiene' : 'empresas no tienen'} titular. </>}
              {sinAbrir > 0 && <>{sinAbrir} con «Mes sin abrir» en {nombreMesActual.toLowerCase()}.</>}
            </span>
          </div>
          {sinAbrir > 0 && (
            filtro !== 'sinAbrir' ? (
              <button type="button" className="cartera-btn-outline" onClick={() => actualizarParametros({ filtro: 'sinAbrir' })}>
                Filtrar «Mes sin abrir»
              </button>
            ) : (
              <button type="button" className="cartera-btn-outline" onClick={() => actualizarParametros({ filtro: null })}>
                Ver todas
              </button>
            )
          )}
        </div>
      )}

      <div id="cartera-resultados" className="cartera-datatable" aria-busy={!resultadoActual}>
        <div className="cartera-datatable-cabecera">
          {activos ? (
            <div
              className="cartera-tabs"
              role="tablist"
              aria-label="Filtrar empresas por vencimiento"
              onKeyDown={(e) => navegarPestanas(e, ['todas', 'vencidas', 'proximas', 'sinAbrir'] as const, filtro, (v) => actualizarParametros({ filtro: v === 'todas' ? null : v }))}
            >
              {filtros.map(({ valor, texto, cantidad }) => (
                <button
                  type="button"
                  role="tab"
                  key={valor}
                  aria-selected={filtro === valor}
                  aria-controls="cartera-resultados"
                  className="cartera-tab"
                  onClick={() => actualizarParametros({ filtro: valor === 'todas' ? null : valor })}
                >
                  {valor !== 'todas' && <span className={`cartera-punto cartera-punto-${valor}`} aria-hidden="true" />}
                  <span>{texto}</span>
                  {filas && <span className="cartera-tab-contador">{cantidad}</span>}
                </button>
              ))}
            </div>
          ) : <div />}
          {toda && (
            <div className="cartera-estados" role="group" aria-label="Estado de la empresa">
              <button type="button" aria-pressed={activos} onClick={() => cambiarEstado('ACTIVO')}>Activas</button>
              <button type="button" aria-pressed={!activos} onClick={() => cambiarEstado('BAJA')}>Dadas de baja</button>
            </div>
          )}
        </div>

        <div className="cartera-datatable-toolbar">
          <div className="buscador cartera-buscador">
            <Icono nombre="buscar" tamano={16} />
            <input
              ref={buscadorRef}
              type="search"
              placeholder="Buscar por RUC o razón social…"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              aria-label="Buscar por RUC o razón social"
            />
          </div>
          <select
            className="cartera-orden"
            aria-label="Ordenar empresas"
            value={orden}
            onChange={(e) => actualizarParametros({ orden: e.target.value === 'nombre' ? 'nombre' : null })}
          >
            <option value="urgencia">{activos ? 'Más urgentes primero' : 'Bajas más recientes'}</option>
            <option value="nombre">Razón social (A–Z)</option>
          </select>
          {hayFiltrosActivos && (
            <div className="cartera-filtros-activos" aria-label="Filtros aplicados">
              {!activos && (
                <button type="button" className="cartera-chip-filtro" onClick={() => cambiarEstado('ACTIVO')}>
                  <span>Dadas de baja</span>
                  <Icono nombre="x" tamano={13} />
                </button>
              )}
              {activos && filtro !== 'todas' && (
                <button type="button" className="cartera-chip-filtro" onClick={() => actualizarParametros({ filtro: null })}>
                  <span>{etiquetasFiltro[filtro]}</span>
                  <Icono nombre="x" tamano={13} />
                </button>
              )}
              {termino && (
                <button type="button" className="cartera-chip-filtro" onClick={() => { setBuscar(''); actualizarParametros({ q: null }); }}>
                  <span>«{termino}»</span>
                  <Icono nombre="x" tamano={13} />
                </button>
              )}
              <button
                type="button"
                className="enlace cartera-limpiar-todo"
                onClick={() => {
                  setBuscar('');
                  if (!activos) setTotalCartera(null);
                  actualizarParametros({ q: null, filtro: null, estado: null });
                }}
              >
                Limpiar
              </button>
            </div>
          )}
        </div>

        {error ? (
          <div className="cartera-error-carga">
            <Aviso tipo="error" titulo={`No se pudieron cargar las empresas de ${nombreMesActual}`}>
              {error} Puedes reintentar sin perder el periodo ni los filtros aplicados.
            </Aviso>
            <button
              type="button"
              className="boton boton-secundario"
              onClick={() => {
                setResultado(undefined);
                setReintento((actual) => actual + 1);
              }}
            >
              <Icono nombre="refrescar" tamano={16} /> Reintentar
            </button>
          </div>
        ) : !filas ? (
          <div className="cartera-datatable-estado">
            <Cargando texto="Cargando empresas…" />
          </div>
        ) : empresasVisibles.length === 0 ? (
          <div className="vacio cartera-datatable-vacio" role="status">
            <strong>
              {termino || filtro !== 'todas'
                ? 'No hay empresas con estos filtros.'
                : !activos
                  ? 'No hay empresas dadas de baja.'
                  : toda
                    ? 'Todavía no hay empresas activas.'
                    : 'Todavía no tienes empresas asignadas.'}
            </strong>
            {(termino || filtro !== 'todas') && (
              <button
                type="button"
                className="enlace"
                onClick={() => {
                  setBuscar('');
                  actualizarParametros({ q: null, filtro: null });
                }}
              >
                Limpiar filtros
              </button>
            )}
            {!toda && !termino && filtro === 'todas' && <span>Pide al contador que te asigne tu cartera.</span>}
          </div>
        ) : (
          <>
            <span className="oculto" role="status">{visibles} en la lista</span>
            <div className="cartera-tabla-wrap">
              <table className="tabla tabla-adaptable cartera-tabla">
                <thead>
                  <tr>
                    <th>Empresa</th>
                    <th>Titular</th>
                    <th>{activos ? 'Vencimiento' : 'Fecha de baja'}</th>
                    {activos && <th>Estado del mes</th>}
                    <th>SIRE</th>
                    <th className="celda-acciones col-acciones-hd">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {empresasPagina.map((empresa) => (
                    <EmpresaEnTabla key={empresa.id} empresa={empresa} usuarioId={cuenta?.id} volverA={rutaActual} />
                  ))}
                </tbody>
              </table>
            </div>
            <PaginacionTabla
              pagina={paginaActual}
              totalPaginas={totalPaginas}
              totalFilas={visibles}
              porPagina={porPagina}
              opciones={[10, 20, 25]}
              onCambiarPagina={setPagina}
              onCambiarPorPagina={setPorPagina}
            />
          </>
        )}
      </div>

      {dialogo === 'registro' && <RegistrarEmpresa onCerrar={() => setDialogo(null)} />}
      {dialogo === 'ayuda' && (
        <Modal titulo="Ayuda sobre empresas" onCerrar={() => setDialogo(null)} ancho={560}>
          <p>El selector <strong>Periodo de trabajo</strong> en la barra superior cambia los vencimientos y los estados del mes que ves en la tabla.</p>
          <p>
            <strong>Vencidas</strong> reúne los meses abiertos cuyo plazo ya pasó. <strong>Próximas a vencer</strong> reúne los que vencen hoy o en los siguientes {DIAS_PROXIMOS} días.{' '}
            <strong>Mes sin abrir</strong> separa las empresas que todavía no tienen abierto el periodo actual.
          </p>
          <p>
            <strong>¿Qué hacer si el mes está «Pendiente»?</strong> Entra en <strong>Ver empresa</strong>, descarga de SIRE o importa el archivo de la propuesta y revisa las compras y ventas del periodo para pasar a la liquidación.
          </p>
          <p>
            <strong>¿Qué hacer si SIRE dice «Sin configurar»?</strong> Puedes registrar las credenciales SOL/SIRE dentro de la ficha de la empresa para descargar automáticamente, o trabajar igualmente importando el archivo de SIRE de forma manual.
          </p>
          <div className="acciones-modal">
            <button type="button" className="boton" onClick={() => setDialogo(null)}>Entendido</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function EmpresaEnTabla({ empresa: f, usuarioId, volverA }: { empresa: FilaEmpresa; usuarioId?: string; volverA: string }) {
  const dias = f.vencimiento ? diasHasta(f.vencimiento) : null;
  const grupo = clasificar(f, dias);
  const clasePlazo = dias !== null && dias < 0 ? 'vencidas' : dias !== null && dias <= DIAS_PROXIMOS ? 'proximas' : grupo;
  const claveEstado = f.periodo?.estado ?? 'SIN_ABRIR';
  const infoEstado = DETALLE_ESTADO_MES[claveEstado] ?? {
    avance: 25,
    tarea: 'Revisar el estado del mes',
    significado: 'Consulta la ficha de la empresa para ver el detalle del periodo.',
    tono: 'gris',
  };
  const etiquetaEstado = f.periodo ? nombreEstado(f.periodo.estado) : 'Mes sin abrir';

  return (
    <tr className={f.estado === 'BAJA' ? 'cartera-fila-baja' : undefined}>
      <td className="cartera-celda-identidad" data-principal="true">
        <div className="cartera-empresa-item">
          <span className="cartera-empresa-ico" aria-hidden="true"><Icono nombre="empresas" tamano={16} /></span>
          <div>
            <Link className="cartera-empresa-link" to={`/empresas/${f.id}`} state={{ volverA }} title={f.razonSocial}>
              <strong>{f.razonSocial}</strong>
            </Link>
            <span className="mono cartera-empresa-ruc">RUC {f.ruc}</span>
          </div>
        </div>
      </td>
      <td data-etiqueta="Titular">
        {f.titular ? (
          <div className="usuario-celda">
            <Avatar nombre={f.titular.nombre} tamano="sm" />
            <div>
              <div>
                {f.titular.nombre}
                {f.titular.usuarioId === usuarioId && <span className="etiqueta-yo">tú</span>}
              </div>
              {f.apoyo && (
                <small className="texto-suave bloque">
                  Apoyo: {f.apoyo.nombre}{f.apoyo.usuarioId === usuarioId && <span className="etiqueta-yo">tú</span>}
                </small>
              )}
            </div>
          </div>
        ) : (
          <span className="emp-badge emp-badge-alerta"><Icono nombre="alerta" tamano={12} /> Sin titular</span>
        )}
      </td>
      {f.estado === 'BAJA' ? (
        <td data-etiqueta="Fecha de baja" className="nowrap">{fecha(f.fechaBaja)}</td>
      ) : (
        <>
          <td className="cartera-fechas" data-etiqueta="Vencimiento">
            <div>{f.vencimiento ? <time dateTime={f.vencimiento.slice(0, 10)}>{fecha(f.vencimiento)}</time> : <span className="texto-suave" title="SUNAT aún no publica el cronograma para este periodo">Sin cronograma</span>}</div>
            {dias !== null && Number.isFinite(dias) && grupo !== 'declaradas' && (
              <span className={`cartera-plazo cartera-plazo-${clasePlazo}`}>
                {dias < 0 ? `Venció hace ${-dias} ${dias === -1 ? 'día' : 'días'}`
                  : dias === 0 ? 'Vence hoy' : dias === 1 ? 'Falta 1 día' : `Faltan ${dias} días`}
              </span>
            )}
          </td>
          <td className="cartera-estado-mes" data-etiqueta="Estado del mes">
            <div className="cartera-estado-cabecera">
              <span className={`emp-badge emp-estado-${infoEstado.tono}`}>
                <span className="emp-dot" aria-hidden="true" />
                <span>{etiquetaEstado}</span>
              </span>
              <Ayuda titulo={`Estado: ${etiquetaEstado}`}>
                <span>{infoEstado.significado}</span>
                <span><strong>Siguiente paso:</strong> {infoEstado.tarea}.</span>
              </Ayuda>
            </div>
            <div
              className="cartera-progreso"
              role="progressbar"
              aria-label={`Avance del mes: ${infoEstado.avance} %`}
              aria-valuenow={infoEstado.avance}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span className={`cartera-progreso-barra cartera-progreso-${infoEstado.tono}`} style={{ width: `${infoEstado.avance}%` }} />
            </div>
            <small className="cartera-tarea">{infoEstado.tarea}</small>
          </td>
        </>
      )}
      <td data-etiqueta="SIRE" className="nowrap">
        {f.credencial ? (
          <span className="emp-badge emp-sire-ok" title={`Registradas el ${fecha(f.credencial.registradaEn)} por ${f.credencial.registradaPor}`}>
            <Icono nombre="check" tamano={12} /> Configuradas
          </span>
        ) : (
          <span className="emp-badge emp-sire-off">
            <Icono nombre="info" tamano={12} /> Sin configurar
          </span>
        )}
      </td>
      <td className="celda-acciones" data-etiqueta="Acciones">
        <div className="acciones-fila">
          <Link className="cartera-ver" to={`/empresas/${f.id}`} state={{ volverA }} aria-label={`Ver empresa: ${f.razonSocial}`}>
            Ver empresa <Icono nombre="flechaDerecha" tamano={14} />
          </Link>
        </div>
      </td>
    </tr>
  );
}

// OBS-05, OBS-06, OBS-09: usar siempre «día / días» y neutralizar la alerta roja cuando la empresa está dada de baja.
export function Vencimiento({ fecha: f, estado, neutral = false }: { fecha: string | null; estado?: string; neutral?: boolean }) {
  if (!f) return <span className="texto-suave">Sin cronograma</span>;
  const dias = diasHasta(f);
  const cerrado = estado === 'DECLARADO' || neutral;
  const clase = cerrado ? '' : dias < 0 ? 'texto-alerta' : dias <= 3 ? 'texto-atencion' : '';
  const detalle = cerrado
    ? ''
    : dias < 0
      ? ` · venció hace ${-dias} ${dias === -1 ? 'día' : 'días'}`
      : dias === 0
        ? ' · vence hoy'
        : dias === 1
          ? ' · falta 1 día'
          : ` · faltan ${dias} días`;
  return <span className={clase}>{fecha(f)}{detalle}</span>;
}

function RegistrarEmpresa({ onCerrar }: { onCerrar: () => void }) {
  const navegar = useNavigate();
  const [ruc, setRuc] = useState('');
  const [razonSocial, setRazon] = useState('');
  const [domicilioFiscal, setDomicilio] = useState('');
  const [duplicada, setDuplicada] = useState<{ id: string; razonSocial: string; estado: 'ACTIVO' | 'BAJA' } | null>(null);
  const { enviando, error, enviar } = useEnvio();
  const consulta = useEnvio();
  const [datosConsultados, setDatosConsultados] = useState<{ estado: string | null; condicion: string | null } | null>(null);
  const rucMal = ruc.length === 11 && !rucValido(ruc) ? 'RUC no válido: revisa los 11 dígitos' : undefined;
  const razonMal = razonSocial.trim() ? revisarTexto(razonSocial) ?? undefined : undefined;
  const domicilioMal = domicilioFiscal.trim() ? revisarTexto(domicilioFiscal) ?? undefined : undefined;

  // OBS-07: advertir si el RUC de 11 dígitos ya existe antes de enviar el formulario.
  useEffect(() => {
    setDuplicada(null);
    if (!rucValido(ruc)) return;
    let activo = true;
    Promise.all([
      api<FilaEmpresa[]>('GET', `/empresas?estado=ACTIVO&buscar=${ruc}`).catch(() => []),
      api<FilaEmpresa[]>('GET', `/empresas?estado=BAJA&buscar=${ruc}`).catch(() => []),
    ]).then(([a, b]) => {
      if (!activo) return;
      const existente = [...a, ...b].find((x) => x.ruc === ruc);
      if (existente) setDuplicada({ id: existente.id, razonSocial: existente.razonSocial, estado: existente.estado });
    });
    return () => { activo = false; };
  }, [ruc]);

  return (
    <Modal titulo="Registrar empresa RER" onCerrar={onCerrar} confirmarDescarte={Boolean(ruc || razonSocial.trim() || domicilioFiscal.trim())}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await enviar(() => api<{ id: string }>('POST', '/empresas', { ruc, razonSocial, domicilioFiscal }));
          if (r) navegar(`/empresas/${r.id}`);
        }}
      >
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        {duplicada && (
          <Aviso tipo="atencion">
            Ya existe una empresa con el RUC <strong className="mono">{ruc}</strong> ({duplicada.razonSocial}
            {duplicada.estado === 'BAJA' ? ', dada de baja' : ''}).{' '}
            <Link to={`/empresas/${duplicada.id}`} onClick={onCerrar}>Abrir ficha</Link>
          </Aviso>
        )}
        <Campo etiqueta="RUC" error={rucMal ?? error?.errorDe('ruc')}>
          <input
            className="mono"
            inputMode="numeric"
            maxLength={11}
            value={ruc}
            disabled={consulta.enviando}
            onChange={(e) => {
              setRuc(e.target.value.replace(/\D/g, ''));
              if (datosConsultados) { setRazon(''); setDomicilio(''); setDatosConsultados(null); }
              consulta.limpiar();
            }}
            required
            autoFocus
          />
        </Campo>
        <button
          type="button"
          className="boton boton-secundario consulta-ruc"
          disabled={!rucValido(ruc) || !!duplicada || consulta.enviando || enviando}
          onClick={async () => {
            const datos = await consulta.enviar(() =>
              api<{ razonSocial: string; domicilioFiscal: string; estado: string | null; condicion: string | null }>('GET', `/empresas/consulta-ruc/${ruc}`),
            );
            if (datos) {
              setRazon(datos.razonSocial);
              setDomicilio(datos.domicilioFiscal);
              setDatosConsultados(datos);
            }
          }}
        >
          <Icono nombre="buscar" /> {consulta.enviando ? 'Consultando…' : 'Consultar RUC'}
        </button>
        {consulta.error && <Aviso tipo="error">{consulta.error.message}</Aviso>}
        {datosConsultados && (
          <Aviso tipo="info">
            Consulta realizada. Estado: {datosConsultados.estado || 'No disponible'} · Condición: {datosConsultados.condicion || 'No disponible'}. Revisa los datos antes de registrar.
          </Aviso>
        )}
        <Campo etiqueta="Razón social" error={razonMal ?? error?.errorDe('razonSocial')} ayuda={`${razonSocial.length} de ${LIMITES.razonSocial} caracteres`}>
          <input value={razonSocial} onChange={(e) => setRazon(e.target.value)} maxLength={LIMITES.razonSocial} disabled={consulta.enviando} required />
        </Campo>
        <Campo etiqueta="Domicilio fiscal (opcional)" error={domicilioMal ?? error?.errorDe('domicilioFiscal')} ayuda={`${domicilioFiscal.length} de ${LIMITES.domicilioFiscal} caracteres`}>
          <input value={domicilioFiscal} onChange={(e) => setDomicilio(e.target.value)} maxLength={LIMITES.domicilioFiscal} disabled={consulta.enviando} />
        </Campo>
        <p className="texto-suave">Régimen: RER (Renta 1.5 %). Después de registrarla, asígnale un practicante titular.</p>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || consulta.enviando || !!duplicada || !rucValido(ruc) || !razonSocial.trim() || !!razonMal || !!domicilioMal}>
            Registrar
          </button>
        </div>
      </form>
    </Modal>
  );
}
