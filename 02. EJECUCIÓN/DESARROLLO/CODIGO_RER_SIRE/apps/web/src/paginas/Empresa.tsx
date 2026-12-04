import { LIMITES, nombrePeriodo, revisarTexto, TRANSICIONES, type EstadoPeriodo, type Transicion } from '@rer/compartido';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, ErrorApi } from '../api';
import { useAvisos } from '../componentes/avisos';
import { Icono } from '../componentes/iconos';
import { Avatar, Aviso, Campo, Cargando, Insignia, Modal, TextoContenible, useEnvio } from '../componentes/ui';
import { fecha, fechaHora, hoyLima, navegarPestanas, nombreEstado, useTitulo } from '../formato';
import { useSesion } from '../sesion';
import { ComprobantesDelMes, type ResumenComprobantesMes } from './Comprobantes';
import { CLAVE_VOLVER_EMPRESAS, Vencimiento, type Persona } from './Empresas';
import './empresa.css';

const DESCRIPCION_ESTADO_MES: Record<EstadoPeriodo, string> = {
  PENDIENTE: 'Falta cargar y revisar los comprobantes de Compras y Ventas antes de enviar al contador.',
  PROCESADO_CON_OBSERVACIONES: 'Hay observaciones o comprobantes por resolver antes de enviar a revisión.',
  EN_REVISION_HUMANA: 'Enviado al contador para contrastar la liquidación FV 621 y validar el periodo.',
  VALIDADO: 'Liquidación validada por el contador. Listo para declarar en SUNAT.',
  DECLARADO: 'Periodo declarado ante SUNAT y cerrado en modo solo lectura.',
};

interface Ficha {
  id: string;
  ruc: string;
  razonSocial: string;
  domicilioFiscal: string | null;
  estado: 'ACTIVO' | 'BAJA';
  fechaBaja: string | null;
  motivoBaja: string | null;
  titular: Persona | null;
  apoyo: Persona | null;
  credencial: { registradaEn: string; registradaPor: string } | null;
  asignaciones: Array<{
    id: string; tipo: 'TITULAR' | 'APOYO'; vigenteDesde: string; vigenteHasta: string | null;
    motivo: string; motivoFin: string | null; usuario: string; asignadoPor: string; retiradoPor: string | null;
  }>;
  periodos: Array<{ id: string; anioMes: string; estado: EstadoPeriodo; vencimiento: string | null; numeroOrden: string | null; automatico: boolean }>;
}

interface DetallePeriodo {
  id: string;
  anioMes: string;
  estado: EstadoPeriodo;
  vencimiento: string | null;
  numeroOrden: string | null;
  automatico: boolean;
  historial: Array<{ desde: string | null; hacia: string; motivo: string | null; fechaHora: string; usuario: string }>;
}

type Dialogo =
  | { tipo: 'editar' }
  | { tipo: 'baja' }
  | { tipo: 'reactivar' }
  | { tipo: 'asignar'; rol: 'TITULAR' | 'APOYO' }
  | { tipo: 'retirar' | 'promover'; persona: Persona; rol: 'TITULAR' | 'APOYO' }
  | { tipo: 'credencial' }
  | { tipo: 'transicion'; t: Transicion };

function rutaRetornoEmpresas(estadoNav: unknown): string {
  if (estadoNav && typeof estadoNav === 'object' && 'volverA' in estadoNav && typeof (estadoNav as { volverA?: unknown }).volverA === 'string') {
    return (estadoNav as { volverA: string }).volverA;
  }
  try {
    const guardada = sessionStorage.getItem(CLAVE_VOLVER_EMPRESAS);
    if (guardada && guardada.startsWith('/empresas')) return guardada;
  } catch {
    /* almacenamiento no disponible */
  }
  return '/empresas';
}

export function Empresa() {
  const { id } = useParams();
  const ubicacion = useLocation();
  const { periodo, puede, elegirPeriodo } = useSesion();
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [mes, setMes] = useState<DetallePeriodo | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const avisar = useAvisos();
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [seccion, setSeccion] = useState<'periodos' | 'cartera' | 'sire'>('periodos');
  const [paso, setPaso] = useState<1 | 2 | 3>(1);
  const [resumenComp, setResumenComp] = useState<ResumenComprobantesMes | null>(null);
  const [confirmaSinMovimientos, setConfirmaSinMovimientos] = useState(false);
  const [filtroAsig, setFiltroAsig] = useState<'TODAS' | 'TITULAR' | 'APOYO'>('TODAS');
  const abrirMes = useEnvio();

  useTitulo(ficha ? ficha.razonSocial.slice(0, 48) : 'Ficha de empresa');

  useEffect(() => {
    setResumenComp(null);
    setConfirmaSinMovimientos(false);
    setPaso(1);
  }, [id, periodo]);

  const cargar = useCallback(async () => {
    try {
      setFicha(await api<Ficha>('GET', `/empresas/${id}`));
      setMes(await api<DetallePeriodo>('GET', `/empresas/${id}/periodos/${periodo}`).catch((e) => {
        if (e instanceof ErrorApi && e.estado === 404) return null;
        throw e;
      }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, periodo]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const terminar = (texto?: string) => {
    setDialogo(null);
    if (texto) avisar({ tipo: 'exito', texto });
    void cargar();
  };

  // H-07: conservar los filtros del listado al volver — migas de pan interactivas
  const volverUrl = rutaRetornoEmpresas(ubicacion.state);
  const etiquetaLista = puede('cartera.asignar') ? 'Empresas' : 'Mis empresas';
  const migas = (
    <nav className="ficha-migas" aria-label="Ruta de navegación">
      <ol>
        <li>
          <Link className="ficha-miga-enlace" to={volverUrl}>
            <Icono nombre="empresas" tamano={15} />
            <span>{etiquetaLista}</span>
          </Link>
        </li>
        {ficha && (
          <>
            <li className="ficha-miga-sep" aria-hidden="true">›</li>
            <li className="ficha-miga-actual" aria-current="page">{ficha.razonSocial}</li>
          </>
        )}
      </ol>
    </nav>
  );
  if (error) return <>{migas}<Aviso tipo="error">{error}</Aviso></>;
  if (!ficha) return <Cargando />;
  const activa = ficha.estado === 'ACTIVO';
  const asignacionesFiltradas = ficha.asignaciones.filter((a) => filtroAsig === 'TODAS' || a.tipo === filtroAsig);
  const acciones = mes && activa ? TRANSICIONES.filter((t) => t.desde === mes.estado && puede(t.permiso)) : [];
  const totalComprobantes = (resumenComp?.comprasTotal ?? 0) + (resumenComp?.ventasTotal ?? 0);
  const pendientesComprobantes = (resumenComp?.comprasPorRevisar ?? 0) + (resumenComp?.ventasPorRevisar ?? 0);
  const sinMovimientos = resumenComp !== null && totalComprobantes === 0;
  const paso1Completo = mes !== null && mes !== undefined;
  const paso2Completo = resumenComp !== null && totalComprobantes > 0 && pendientesComprobantes === 0;
  const paso3Completo = mes !== null && mes !== undefined && ['EN_REVISION_HUMANA', 'VALIDADO', 'DECLARADO'].includes(mes.estado);
  const pasosStepper = [
    { numero: 1 as const, titulo: 'Estado y vencimiento', subtitulo: mes ? nombreEstado(mes.estado) : 'Mes sin abrir', completo: paso1Completo },
    { numero: 2 as const, titulo: 'Comprobantes', subtitulo: resumenComp ? `${totalComprobantes} cargados` : 'Compras y ventas', completo: paso2Completo, bloqueado: !mes },
    { numero: 3 as const, titulo: 'Envío e historial', subtitulo: paso3Completo ? 'Enviado' : 'Verificar y enviar', completo: paso3Completo, bloqueado: !mes },
  ];

  return (
    <div className="ficha-empresa">
      {migas}
      <div className="encabezado ficha-cabecera">
        <div className="ficha-cabecera-info">
          <div className="ficha-titulo-fila">
            {/* H-06: limitar líneas del título para que nombres de símbolos no invadan la ficha */}
            <h1 className="ficha-titulo" title={ficha.razonSocial}>{ficha.razonSocial}</h1>
            <span className={`ficha-estado-badge${activa ? ' activa' : ' baja'}`}>
              <span className="ficha-estado-punto" aria-hidden="true" />
              {activa ? 'Empresa activa' : 'Dada de baja'}
            </span>
          </div>
          <p className="texto-suave">
            <span className="mono">RUC {ficha.ruc}</span> · RER ·{' '}
            {ficha.domicilioFiscal ? <TextoContenible texto={ficha.domicilioFiscal} max={110} /> : 'Sin domicilio registrado'}
          </p>
        </div>
        {/* H-20, H-21 y OBS-08: botones alineados en línea; «Dar de baja» directo con confirmación en lugar de un menú de 1 opción */}
        {puede('empresas.gestionar') && (
          <div className="botones">
            {activa ? (
              <>
                <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'editar' })}>Editar</button>
                <button type="button" className="boton boton-peligro-suave" onClick={() => setDialogo({ tipo: 'baja' })}>Dar de baja</button>
              </>
            ) : (
              <button type="button" className="boton" onClick={() => setDialogo({ tipo: 'reactivar' })}>Reactivar</button>
            )}
          </div>
        )}
      </div>
      {!activa && <Aviso tipo="atencion">Dada de baja el {fecha(ficha.fechaBaja)}: {ficha.motivoBaja}. Su historial se conserva.</Aviso>}

      <div className="ficha-tabs-barra">
        <div
          className="ficha-tabs"
          role="tablist"
          aria-label="Secciones de la empresa"
          onKeyDown={(e) => navegarPestanas(e, ['periodos', 'cartera', 'sire'] as const, seccion, setSeccion)}
        >
          <button type="button" role="tab" className="ficha-tab" aria-selected={seccion === 'periodos'} onClick={() => setSeccion('periodos')}>
            Periodos
          </button>
          <button type="button" role="tab" className="ficha-tab" aria-selected={seccion === 'cartera'} onClick={() => setSeccion('cartera')}>
            Cartera
          </button>
          <button type="button" role="tab" className="ficha-tab" aria-selected={seccion === 'sire'} onClick={() => setSeccion('sire')}>
            Credenciales SIRE
            <span className={`ficha-tab-pill${ficha.credencial ? ' ok' : ''}`}>
              {ficha.credencial ? 'Activas' : 'Sin configurar'}
            </span>
          </button>
        </div>
      </div>

      <div className="ficha-panel">
        <div className="rejilla ficha-contenido">
          {seccion === 'periodos' && (
            <div className="ficha-stepper-contenedor">
              <div className="ficha-stepper-cabecera">
                <div>
                  <span className="ficha-etiqueta">Periodo de trabajo</span>
                  <h2 className="ficha-periodo-titulo">
                    {nombrePeriodo(periodo)}
                    {mes === null && <span className="ficha-sin-abrir">Mes sin abrir</span>}
                  </h2>
                </div>
                {mes && (
                  <div className="ficha-stepper-resumen-rapido">
                    <Insignia estado={mes.estado} texto={nombreEstado(mes.estado)} />
                    <Vencimiento fecha={mes.vencimiento} estado={mes.estado} neutral={!activa} />
                  </div>
                )}
              </div>

              {/* Stepper estilo React Bits: 1. Estado y vencimiento → 2. Comprobantes → 3. Envío e historial */}
              <ol className="stepper-barra" aria-label="Pasos del periodo">
                {pasosStepper.map((item, index) => {
                  const activo = paso === item.numero;
                  const completado = item.completo && !activo;
                  return (
                    <li key={item.numero} className={`stepper-item${activo ? ' activo' : ''}${completado ? ' completado' : ''}`}>
                      <button
                        type="button"
                        className="stepper-boton"
                        disabled={item.bloqueado}
                        aria-current={activo ? 'step' : undefined}
                        onClick={() => setPaso(item.numero)}
                      >
                        <span className="stepper-circulo" aria-hidden="true">
                          {completado ? <Icono nombre="check" tamano={14} /> : item.numero}
                        </span>
                        <span className="stepper-textos">
                          <strong>{item.titulo}</strong>
                          <small>{item.subtitulo}</small>
                        </span>
                      </button>
                      {index < pasosStepper.length - 1 && (
                        <span className={`stepper-linea${item.completo ? ' llena' : ''}`} aria-hidden="true" />
                      )}
                    </li>
                  );
                })}
              </ol>

              {/* Paso 1: Estado y vencimiento */}
              <section className="stepper-panel" hidden={paso !== 1}>
                {mes === undefined ? <Cargando /> : mes === null ? (
                  <div className="ficha-abrir-bloque">
                    {!activa ? (
                      <p className="texto-suave">Este periodo no se abrió antes de la baja de la empresa.</p>
                    ) : puede('periodo.crear') ? (
                      <>
                        <p className="texto-suave">Abre el mes para comenzar a cargar comprobantes y preparar la liquidación del periodo.</p>
                        {abrirMes.error && <Aviso tipo="error">{abrirMes.error.message}</Aviso>}
                        <button
                          type="button"
                          className="boton"
                          disabled={abrirMes.enviando}
                          onClick={async () => {
                            const r = await abrirMes.enviar(() => api('POST', `/empresas/${id}/periodos`, { anioMes: periodo }));
                            if (r) {
                              terminar(`${nombrePeriodo(periodo)} abierto en estado Pendiente.`);
                              setPaso(2);
                            }
                          }}
                        >
                          Abrir el mes
                        </button>
                      </>
                    ) : (
                      <p className="texto-suave">El practicante asignado o el contador deben abrir este mes para empezar a trabajar en el periodo.</p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="ficha-metricas">
                      <div className="ficha-metrica">
                        <span className="ficha-metrica-etiqueta">Estado actual</span>
                        <div className="ficha-metrica-valor">
                          <Insignia estado={mes.estado} texto={nombreEstado(mes.estado)} />
                        </div>
                        <small className="texto-suave">{DESCRIPCION_ESTADO_MES[mes.estado]}</small>
                      </div>
                      <div className="ficha-metrica">
                        <span className="ficha-metrica-etiqueta">Vencimiento SUNAT</span>
                        <div className="ficha-metrica-valor">
                          <Vencimiento fecha={mes.vencimiento} estado={mes.estado} neutral={!activa} />
                        </div>
                        <small className="texto-suave">Fecha límite según cronograma RER.</small>
                      </div>
                      <div className="ficha-metrica">
                        <span className="ficha-metrica-etiqueta">Apertura del mes</span>
                        <div className="ficha-metrica-valor">
                          <strong>{mes.automatico ? 'Mes abierto automáticamente (día 1)' : 'Mes abierto manualmente'}</strong>
                        </div>
                        {mes.numeroOrden && <small className="mono">N.º de orden: {mes.numeroOrden}</small>}
                      </div>
                    </div>
                  </>
                )}
              </section>

              {/* Paso 2: Comprobantes (siempre montado cuando mes existe para mantener el resumen sincronizado) */}
              {mes && (
                <section className="stepper-panel" hidden={paso !== 2}>
                  <ComprobantesDelMes
                    key={mes.id}
                    clienteId={ficha.id}
                    anioMes={mes.anioMes}
                    activa={activa}
                    estadoMes={mes.estado}
                    conCredencial={!!ficha.credencial}
                    editable={activa && ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'].includes(mes.estado)}
                    onResumenCambio={setResumenComp}
                  />
                </section>
              )}

              {/* Paso 3: Verificación previa al envío + Historial */}
              {mes && (
                <section className="stepper-panel" hidden={paso !== 3}>
                  <div className="ficha-paso3-rejilla">
                    <div className="ficha-checklist-tarjeta">
                      <h3>Lista de verificación previa al envío</h3>
                      <ul className="ficha-checklist">
                        <li className={resumenComp && resumenComp.comprasTotal > 0 && resumenComp.comprasPorRevisar === 0 ? 'hecho' : ''}>
                          <Icono nombre={resumenComp && resumenComp.comprasTotal > 0 && resumenComp.comprasPorRevisar === 0 ? 'checkCirculo' : 'info'} tamano={18} />
                          <div>
                            <strong>Compras (RCE)</strong>
                            <small>
                              {!resumenComp
                                ? 'Consultando…'
                                : resumenComp.comprasTotal === 0
                                  ? 'Sin comprobantes cargados.'
                                  : resumenComp.comprasPorRevisar > 0
                                    ? `${resumenComp.comprasTotal} cargadas · faltan ${resumenComp.comprasPorRevisar} por revisar.`
                                    : `${resumenComp.comprasTotal} comprobantes revisados y decididos.`}
                            </small>
                          </div>
                          {resumenComp && resumenComp.comprasTotal > 0 ? (
                            <Link className="boton boton-secundario ficha-checklist-btn" to={`/empresas/${ficha.id}/comprobantes/compras`}>
                              <Icono nombre="documento" tamano={15} />
                              <span>Ir a compras</span>
                              <Icono nombre="flechaDerecha" tamano={14} />
                            </Link>
                          ) : (
                            <button type="button" className="boton boton-secundario ficha-checklist-btn" onClick={() => setPaso(2)}>
                              <Icono nombre="subir" tamano={15} />
                              <span>Ir a compras</span>
                              <Icono nombre="flechaDerecha" tamano={14} />
                            </button>
                          )}
                        </li>
                        <li className={resumenComp && resumenComp.ventasTotal > 0 && resumenComp.ventasPorRevisar === 0 ? 'hecho' : ''}>
                          <Icono nombre={resumenComp && resumenComp.ventasTotal > 0 && resumenComp.ventasPorRevisar === 0 ? 'checkCirculo' : 'info'} tamano={18} />
                          <div>
                            <strong>Ventas (RVIE)</strong>
                            <small>
                              {!resumenComp
                                ? 'Consultando…'
                                : resumenComp.ventasTotal === 0
                                  ? 'Sin comprobantes cargados.'
                                  : resumenComp.ventasPorRevisar > 0
                                    ? `${resumenComp.ventasTotal} cargadas · faltan ${resumenComp.ventasPorRevisar} por revisar.`
                                    : `${resumenComp.ventasTotal} comprobantes revisados y decididos.`}
                            </small>
                          </div>
                          {resumenComp && resumenComp.ventasTotal > 0 ? (
                            <Link className="boton boton-secundario ficha-checklist-btn" to={`/empresas/${ficha.id}/comprobantes/ventas`}>
                              <Icono nombre="documento" tamano={15} />
                              <span>Ir a ventas</span>
                              <Icono nombre="flechaDerecha" tamano={14} />
                            </Link>
                          ) : (
                            <button type="button" className="boton boton-secundario ficha-checklist-btn" onClick={() => setPaso(2)}>
                              <Icono nombre="subir" tamano={15} />
                              <span>Ir a ventas</span>
                              <Icono nombre="flechaDerecha" tamano={14} />
                            </button>
                          )}
                        </li>
                        <li>
                          <Icono nombre="calculadora" tamano={18} />
                          <div>
                            <strong>Declaración mensual (FV 621)</strong>
                            <small>Verifica el IGV, Renta RER y la comparación casilla por casilla con SUNAT.</small>
                          </div>
                          <Link className="boton boton-secundario ficha-checklist-btn" to={`/empresas/${ficha.id}/liquidacion`}>
                            <Icono nombre="calculadora" tamano={15} />
                            <span>Ver declaración mensual</span>
                            <Icono nombre="flechaDerecha" tamano={14} />
                          </Link>
                        </li>
                      </ul>

                      {acciones.length > 0 && (
                        <div className="ficha-envio-bloque">
                          {sinMovimientos && acciones.some((t) => t.hacia === 'EN_REVISION_HUMANA') && (
                            <Aviso tipo="atencion" titulo="Mes sin comprobantes cargados">
                              No hay compras ni ventas registradas en {nombrePeriodo(mes.anioMes)}. Si este periodo se declara sin movimientos (en cero), marca la confirmación para habilitar el envío al contador.
                              <label className="casilla-confirmar">
                                <input
                                  type="checkbox"
                                  checked={confirmaSinMovimientos}
                                  onChange={(e) => setConfirmaSinMovimientos(e.target.checked)}
                                />
                                Confirmo que {nombrePeriodo(mes.anioMes)} no tuvo movimientos (sin comprobantes)
                              </label>
                            </Aviso>
                          )}
                          <div className="botones">
                            {acciones.map((t) => {
                              const bloqueadoEnvio = t.hacia === 'EN_REVISION_HUMANA' && sinMovimientos && !confirmaSinMovimientos;
                              return (
                                <button
                                  key={t.hacia}
                                  type="button"
                                  className={t.exigeMotivo ? 'boton boton-secundario' : 'boton'}
                                  disabled={bloqueadoEnvio}
                                  onClick={() => setDialogo({ tipo: 'transicion', t })}
                                >
                                  {t.accion}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="ficha-historial-tarjeta">
                      <h3>Historial del mes</h3>
                      <ol className="linea-tiempo">
                        {mes.historial.map((h, i) => (
                          <li key={i}>
                            <strong>{nombreEstado(h.hacia)}</strong>
                            <span className="texto-suave"> · {h.usuario} · {fechaHora(h.fechaHora)}</span>
                            {h.motivo && <div className="motivo">{h.motivo}</div>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                </section>
              )}

              {/* Controles de navegación del Stepper */}
              {mes && (
                <div className="stepper-pie">
                  <button
                    type="button"
                    className="boton boton-secundario"
                    disabled={paso === 1}
                    onClick={() => setPaso((p) => (p === 3 ? 2 : 1))}
                  >
                    <Icono nombre="flechaIzquierda" tamano={15} /> Paso anterior
                  </button>
                  <span className="texto-suave">Paso {paso} de 3</span>
                  {paso < 3 ? (
                    <button
                      type="button"
                      className="boton"
                      onClick={() => setPaso((p) => (p === 1 ? 2 : 3))}
                    >
                      Siguiente paso <Icono nombre="flechaDerecha" tamano={15} />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              )}
            </div>
          )}

          <section className="ficha-cartera-panel" hidden={seccion !== 'cartera'}>
            <div className="ficha-cartera-tarjetas">
              <div className="ficha-responsable-card">
                <div className="ficha-responsable-cabecera">
                  <span className="ficha-metrica-etiqueta">Titular asignado</span>
                  {activa && puede('cartera.asignar') && (
                    <div className="ficha-responsable-acciones">
                      <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'asignar', rol: 'TITULAR' })}>
                        {ficha.titular ? 'Cambiar' : 'Asignar'}
                      </button>
                      {ficha.titular && (
                        <button type="button" className="boton boton-peligro-suave" onClick={() => setDialogo({ tipo: 'retirar', persona: ficha.titular!, rol: 'TITULAR' })}>
                          Retirar
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {ficha.titular ? (
                  <div className="ficha-responsable-persona">
                    <Avatar nombre={ficha.titular.nombre} tamano="lg" estado="ACTIVO" />
                    <div>
                      <strong>{ficha.titular.nombre}</strong>
                      <small className="texto-suave">Practicante responsable principal</small>
                    </div>
                  </div>
                ) : (
                  <p className="texto-alerta" style={{ margin: '8px 0 0' }}>Sin titular asignado</p>
                )}
              </div>

              <div className="ficha-responsable-card">
                <div className="ficha-responsable-cabecera">
                  <span className="ficha-metrica-etiqueta">Apoyo temporal</span>
                  {activa && puede('cartera.asignar') && (
                    <div className="ficha-responsable-acciones">
                      {!ficha.apoyo && (
                        <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'asignar', rol: 'APOYO' })}>Asignar</button>
                      )}
                      {ficha.apoyo && (
                        <>
                          <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'promover', persona: ficha.apoyo!, rol: 'APOYO' })}>
                            Pasar a titular
                          </button>
                          <button type="button" className="boton boton-peligro-suave" onClick={() => setDialogo({ tipo: 'retirar', persona: ficha.apoyo!, rol: 'APOYO' })}>
                            Retirar
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
                {ficha.apoyo ? (
                  <div className="ficha-responsable-persona">
                    <Avatar nombre={ficha.apoyo.nombre} tamano="lg" estado="ACTIVO" />
                    <div>
                      <strong>{ficha.apoyo.nombre}</strong>
                      <small className="texto-suave">Cobertura temporal de la empresa</small>
                    </div>
                  </div>
                ) : (
                  <p className="texto-suave" style={{ margin: '8px 0 0' }}>Sin apoyo temporal asignado.</p>
                )}
              </div>
            </div>

            <div className="ficha-datatable-card">
              <div className="ficha-datatable-cabecera">
                <div>
                  <h3>Historial de asignaciones ({ficha.asignaciones.length})</h3>
                  <p className="texto-suave">Registro de responsables titulares y apoyos temporales de la empresa.</p>
                </div>
                <select
                  aria-label="Filtrar historial por rol"
                  className="ficha-filtro-select"
                  value={filtroAsig}
                  onChange={(e) => setFiltroAsig(e.target.value as 'TODAS' | 'TITULAR' | 'APOYO')}
                >
                  <option value="TODAS">Todos los roles ({ficha.asignaciones.length})</option>
                  <option value="TITULAR">Solo Titular</option>
                  <option value="APOYO">Solo Apoyo temporal</option>
                </select>
              </div>
              {asignacionesFiltradas.length === 0 ? (
                <p className="vacio" style={{ margin: 0, border: 0 }}>No hay asignaciones con este filtro.</p>
              ) : (
                <div className="tabla-contenedor" style={{ border: 0, borderRadius: 0, boxShadow: 'none' }}>
                  <table className="tabla tabla-adaptable ficha-datatable">
                    <thead>
                      <tr>
                        <th>Persona</th>
                        <th>Rol</th>
                        <th>Vigencia</th>
                        <th>Detalle</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {asignacionesFiltradas.map((a) => (
                        <tr key={a.id}>
                          <td data-principal="true">
                            <div className="usuario-celda">
                              <Avatar nombre={a.usuario} tamano="sm" estado={a.vigenteHasta ? 'INACTIVO' : 'ACTIVO'} />
                              <strong>{a.usuario}</strong>
                            </div>
                          </td>
                          <td data-etiqueta="Rol">
                            <span className="ficha-rol-tag">{a.tipo === 'TITULAR' ? 'Titular' : 'Apoyo temporal'}</span>
                          </td>
                          <td data-etiqueta="Vigencia" className="nowrap">
                            <div>Desde {fechaHora(a.vigenteDesde)}</div>
                            {a.vigenteHasta && <small className="texto-suave">Hasta {fechaHora(a.vigenteHasta)}</small>}
                          </td>
                          <td data-etiqueta="Detalle" className="texto-suave">
                            <div>Asignó {a.asignadoPor}: {a.motivo}</div>
                            {a.motivoFin && <small>Retiro{a.retiradoPor ? ` (${a.retiradoPor})` : ''}: {a.motivoFin}</small>}
                          </td>
                          <td data-etiqueta="Estado">
                            <Insignia estado={a.vigenteHasta ? 'INACTIVO' : 'ACTIVO'} texto={a.vigenteHasta ? 'Finalizada' : 'Vigente'} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="tarjeta ficha-seccion" hidden={seccion !== 'sire'}>
            <h2>Credenciales SIRE</h2>
            {ficha.credencial ? (
              <p>Configuradas el {fechaHora(ficha.credencial.registradaEn)} por {ficha.credencial.registradaPor}.</p>
            ) : (
              <p className="texto-suave">Sin configurar. Sin ellas, los comprobantes se cargan con el archivo de SIRE.</p>
            )}
            <p className="texto-suave">Por seguridad nadie puede ver las credenciales guardadas; solo registrarlas o reemplazarlas.</p>
            <PruebaConexion clienteId={ficha.id} disponible={activa && !!ficha.credencial}>
              {activa && puede('credenciales.registrar') && (
                <button type="button" className="boton boton-secundario" onClick={() => setDialogo({ tipo: 'credencial' })}>{ficha.credencial ? 'Reemplazar' : 'Registrar'}</button>
              )}
            </PruebaConexion>
          </section>

          {/* H-13 y OBS-05: tabla interactiva estilo Data Table con hover claro para cambiar de mes */}
          <section className="ficha-meses" hidden={seccion !== 'periodos'}>
            <div className="ficha-datatable-card">
              <div className="ficha-datatable-cabecera">
                <div>
                  <h2>Meses abiertos ({ficha.periodos.length})</h2>
                  <p className="texto-suave">Haz clic en cualquier mes para cambiar el periodo de trabajo.</p>
                </div>
              </div>
              {ficha.periodos.length === 0 ? (
                <p className="texto-suave" style={{ padding: '16px 18px', margin: 0 }}>Ninguno todavía.</p>
              ) : (
                <div className="tabla-contenedor" style={{ border: 0, borderRadius: 0, boxShadow: 'none' }}>
                  <table className="tabla tabla-adaptable ficha-datatable ficha-meses-tabla">
                    <thead>
                      <tr>
                        <th>Mes</th>
                        <th>Estado</th>
                        <th>Vencimiento SUNAT</th>
                        <th className="celda-acciones"><span className="oculto">Acción</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {ficha.periodos.map((p) => {
                        const esActual = p.anioMes === periodo;
                        return (
                          <tr
                            key={p.id}
                            className={`ficha-mes-fila${esActual ? ' activa' : ''}`}
                            onClick={() => { if (!esActual) elegirPeriodo(p.anioMes); }}
                          >
                            <td data-principal="true">
                              <button
                                type="button"
                                className="ficha-mes-boton"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  elegirPeriodo(p.anioMes);
                                }}
                              >
                                {nombrePeriodo(p.anioMes)}
                              </button>
                            </td>
                            <td data-etiqueta="Estado"><Insignia estado={p.estado} texto={nombreEstado(p.estado)} /></td>
                            <td data-etiqueta="Vence"><Vencimiento fecha={p.vencimiento} estado={p.estado} neutral={!activa} /></td>
                            <td className="celda-acciones" data-etiqueta="Acción">
                              <div className="acciones-fila">
                                {esActual ? (
                                  <span className="ficha-mes-actual-pill">Seleccionado</span>
                                ) : (
                                  <span className="ficha-mes-cambiar">
                                    Cambiar a este mes <Icono nombre="flechaDerecha" tamano={14} />
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {dialogo?.tipo === 'editar' && <EditarEmpresa ficha={ficha} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'baja' && <DarDeBaja ficha={ficha} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'reactivar' && (
        <ConMotivo titulo="Reactivar empresa" boton="Reactivar" texto="La empresa vuelve a la cartera. Después tendrás que asignarle un titular."
          enviarA={(motivo) => api<{ mensaje: string }>('POST', `/empresas/${id}/reactivacion`, { motivo })} onCerrar={() => setDialogo(null)} onListo={terminar} />
      )}
      {dialogo?.tipo === 'asignar' && <Asignar clienteId={ficha.id} rol={dialogo.rol} ficha={ficha} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'retirar' && (
        <ConMotivo titulo={`Retirar ${dialogo.rol === 'TITULAR' ? 'titular' : 'apoyo temporal'}`} boton="Retirar"
          texto={`${dialogo.persona.nombre} dejará de ver esta empresa. Lo que ya hizo se conserva con su nombre.`}
          enviarA={(motivo) => api<{ mensaje: string }>('POST', `/empresas/${id}/asignaciones/${dialogo.persona.asignacionId}/retiro`, { motivo })}
          onCerrar={() => setDialogo(null)} onListo={terminar} />
      )}
      {dialogo?.tipo === 'promover' && (
        <ConMotivo titulo="Pasar el apoyo a titular" boton="Pasar a titular"
          texto={`${dialogo.persona.nombre} será el titular${ficha.titular ? ` en lugar de ${ficha.titular.nombre}` : ''}.`}
          enviarA={(motivo) => api('POST', `/empresas/${id}/asignaciones/${dialogo.persona.asignacionId}/promocion`, { motivo }).then(() => ({ mensaje: 'El apoyo ahora es el titular.' }))}
          onCerrar={() => setDialogo(null)} onListo={terminar} />
      )}
      {dialogo?.tipo === 'credencial' && <Credencial clienteId={ficha.id} onCerrar={() => setDialogo(null)} onListo={terminar} />}
      {dialogo?.tipo === 'transicion' && mes && (
        <CambiarEstado
          clienteId={ficha.id}
          razonSocial={ficha.razonSocial}
          mes={mes}
          t={dialogo.t}
          onCerrar={() => setDialogo(null)}
          onListo={terminar}
        />
      )}
    </div>
  );
}

interface PropsDialogo {
  onCerrar: () => void;
  onListo: (mensaje?: string) => void;
}

function ConMotivo({ titulo, boton, texto, enviarA, onCerrar, onListo }: PropsDialogo & { titulo: string; boton: string; texto: string; enviarA: (motivo: string) => Promise<{ mensaje: string }> }) {
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  const motivoMal = motivo.trim() ? revisarTexto(motivo) ?? undefined : undefined;
  return (
    <Modal titulo={titulo} onCerrar={onCerrar} confirmarDescarte={Boolean(motivo.trim())}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => enviarA(motivo));
        if (r) onListo(r.mensaje);
      }}>
        <p>{texto}</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Motivo" error={motivoMal ?? error?.errorDe('motivo')}>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} required autoFocus />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !motivo.trim() || !!motivoMal}>{boton}</button>
        </div>
      </form>
    </Modal>
  );
}

// H-05: misma validación que en el alta (razón social obligatoria + revisarTexto) y «Guardar» deshabilitado mientras haya errores.
function EditarEmpresa({ ficha, onCerrar, onListo }: PropsDialogo & { ficha: Ficha }) {
  const [razonSocial, setRazon] = useState(ficha.razonSocial);
  const [domicilioFiscal, setDomicilio] = useState(ficha.domicilioFiscal ?? '');
  const { enviando, error, enviar } = useEnvio();
  const razonMal = !razonSocial.trim() ? 'La razón social es obligatoria' : revisarTexto(razonSocial) ?? undefined;
  const domicilioMal = domicilioFiscal.trim() ? revisarTexto(domicilioFiscal) ?? undefined : undefined;
  const sinCambios = razonSocial.trim() === ficha.razonSocial && domicilioFiscal.trim() === (ficha.domicilioFiscal ?? '');
  return (
    <Modal titulo="Editar empresa" onCerrar={onCerrar} confirmarDescarte={!sinCambios}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (razonMal || domicilioMal) return;
        const r = await enviar(() => api<{ mensaje: string }>('PATCH', `/empresas/${ficha.id}`, { razonSocial, domicilioFiscal }));
        if (r) onListo(r.mensaje);
      }}>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="RUC" ayuda="El RUC identifica a la empresa y no se cambia."><input className="mono" value={ficha.ruc} disabled /></Campo>
        <Campo etiqueta="Razón social" error={razonMal ?? error?.errorDe('razonSocial')} ayuda={`${razonSocial.length} de ${LIMITES.razonSocial} caracteres`}>
          <input value={razonSocial} onChange={(e) => setRazon(e.target.value)} maxLength={LIMITES.razonSocial} required />
        </Campo>
        <Campo etiqueta="Domicilio fiscal" error={domicilioMal ?? error?.errorDe('domicilioFiscal')} ayuda={`${domicilioFiscal.length} de ${LIMITES.domicilioFiscal} caracteres`}>
          <input value={domicilioFiscal} onChange={(e) => setDomicilio(e.target.value)} maxLength={LIMITES.domicilioFiscal} />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !!razonMal || !!domicilioMal}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function DarDeBaja({ ficha, onCerrar, onListo }: PropsDialogo & { ficha: Ficha }) {
  const [fechaBaja, setFecha] = useState(hoyLima());
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  const motivoMal = motivo.trim() ? revisarTexto(motivo) ?? undefined : undefined;
  return (
    <Modal titulo="Dar de baja la empresa" onCerrar={onCerrar} confirmarDescarte={Boolean(motivo.trim())}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('POST', `/empresas/${ficha.id}/baja`, { fechaBaja, motivo }));
        if (r) onListo(r.mensaje);
      }}>
        <Aviso tipo="atencion">
          {ficha.razonSocial.slice(0, 80)} dejará de aparecer en la cartera. Se retiran sus asignaciones y se eliminan sus credenciales SIRE.
          Su historial no se borra y se puede reactivar.
        </Aviso>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="Fecha de baja"><input type="date" value={fechaBaja} onChange={(e) => setFecha(e.target.value)} required /></Campo>
        <Campo etiqueta="Motivo" error={motivoMal ?? error?.errorDe('motivo')}>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton boton-peligro" disabled={enviando || !motivo.trim() || !!motivoMal}>Dar de baja</button>
        </div>
      </form>
    </Modal>
  );
}

interface UsuarioLista {
  id: string;
  nombre: string;
  roles: string[];
  estado: string;
}

function Asignar({ clienteId, rol, ficha, onCerrar, onListo }: PropsDialogo & { clienteId: string; rol: 'TITULAR' | 'APOYO'; ficha: Ficha }) {
  const [usuarios, setUsuarios] = useState<UsuarioLista[]>([]);
  const [usuarioId, setUsuarioId] = useState('');
  const [motivo, setMotivo] = useState('');
  const { enviando, error, enviar } = useEnvio();
  useEffect(() => {
    api<UsuarioLista[]>('GET', '/usuarios').then((lista) => setUsuarios(lista.filter((u) => u.estado === 'ACTIVO'
      && (u.roles.includes('PRACTICANTE') || (rol === 'APOYO' && u.roles.includes('CONTADOR')))
      && u.id !== ficha.titular?.usuarioId && u.id !== ficha.apoyo?.usuarioId))).catch(() => setUsuarios([]));
  }, [rol, ficha]);
  return (
    <Modal titulo={rol === 'TITULAR' ? (ficha.titular ? 'Cambiar titular' : 'Asignar titular') : 'Asignar apoyo temporal'} onCerrar={onCerrar} confirmarDescarte={Boolean(motivo.trim())}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api('POST', `/empresas/${clienteId}/asignaciones`, { usuarioId, tipo: rol, motivo }));
        if (r) onListo(rol === 'TITULAR' ? 'Titular asignado.' : 'Apoyo temporal asignado.');
      }}>
        <p className="texto-suave">
          {rol === 'TITULAR' ? 'El titular es el practicante responsable de la empresa.' : 'El apoyo temporal cubre una ausencia o una carga alta; puede ser otro practicante o el contador.'}
          {' '}Solo quien es titular o apoyo puede ver y trabajar la empresa.
        </p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta={rol === 'TITULAR' ? 'Practicante' : 'Persona'}>
          <select value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} required>
            <option value="">Elige…</option>
            {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}{u.roles.includes('CONTADOR') ? ' (contador)' : ''}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Motivo"><textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={2} required /></Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || !usuarioId || !motivo.trim()}>Asignar</button>
        </div>
      </form>
    </Modal>
  );
}

interface Prueba {
  ok: boolean;
  autenticacion: { ok: boolean; detalle: string };
  autorizacion: { ok: boolean; detalle: string };
}

function PruebaConexion({ clienteId, disponible, children }: { clienteId: string; disponible: boolean; children: ReactNode }) {
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Prueba | null>(null);
  const [error, setError] = useState<string | null>(null);
  const probar = async () => {
    setEnviando(true);
    setResultado(null);
    setError(null);
    try {
      setResultado(await api<Prueba>('POST', `/empresas/${clienteId}/credencial-sire/prueba`));
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo conectar con el servidor.');
    } finally {
      setEnviando(false);
    }
  };
  return (
    <>
      <div className="botones">
        {children}
        {disponible && (
          <button type="button" className="boton boton-secundario" disabled={enviando} onClick={() => void probar()}>
            {enviando ? 'Probando conexión…' : 'Probar conexión'}
          </button>
        )}
      </div>
      {enviando && <p className="texto-suave">Consultando a SUNAT con las credenciales guardadas. Puede tardar hasta un minuto; no se descarga nada.</p>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {resultado && (
        <Aviso tipo={resultado.ok ? 'exito' : resultado.autenticacion.ok ? 'atencion' : 'error'}>
          <strong>{resultado.ok ? 'La conexión con SIRE funciona.' : resultado.autenticacion.ok ? 'Las credenciales son correctas, pero SIRE no respondió como se esperaba.' : 'No se pudo ingresar a SUNAT.'}</strong>
          <p><strong>{resultado.autenticacion.ok ? '✓' : '✗'} Ingreso a SUNAT (token):</strong> {resultado.autenticacion.detalle}</p>
          <p><strong>{resultado.autorizacion.ok ? '✓' : '✗'} Acceso a SIRE (compras y ventas):</strong> {resultado.autorizacion.detalle}</p>
        </Aviso>
      )}
    </>
  );
}

function Credencial({ clienteId, onCerrar, onListo }: PropsDialogo & { clienteId: string }) {
  const [d, setD] = useState({ clientId: '', clientSecret: '', usuarioSol: '', claveSol: '', codigo: '' });
  const { enviando, error, enviar } = useEnvio();
  const cambiar = (campo: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [campo]: e.target.value });
  return (
    <Modal titulo="Credenciales SIRE" onCerrar={onCerrar} confirmarDescarte={Boolean(d.clientId || d.clientSecret || d.usuarioSol || d.claveSol)}>
      <form autoComplete="off" onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('PUT', `/empresas/${clienteId}/credencial-sire`, d));
        if (r) onListo(r.mensaje);
      }}>
        <p className="texto-suave">Son las credenciales de la API de SIRE que genera la empresa en SUNAT Operaciones en Línea. Se guardan cifradas y nadie podrá verlas después.</p>
        {error && <Aviso tipo="error">{error.message}</Aviso>}
        <Campo etiqueta="ID de cliente (client_id)"><input value={d.clientId} onChange={cambiar('clientId')} required /></Campo>
        <Campo etiqueta="Clave de cliente (client_secret)"><input type="password" autoComplete="new-password" value={d.clientSecret} onChange={cambiar('clientSecret')} required /></Campo>
        <Campo etiqueta="Usuario SOL"><input value={d.usuarioSol} onChange={cambiar('usuarioSol')} maxLength={20} required /></Campo>
        <Campo etiqueta="Clave SOL"><input type="password" autoComplete="new-password" value={d.claveSol} onChange={cambiar('claveSol')} required /></Campo>
        <Campo etiqueta="Tu código de verificación" ayuda="Para confirmar que eres tú.">
          <input className="codigo" inputMode="numeric" maxLength={6} value={d.codigo} onChange={(e) => setD({ ...d, codigo: e.target.value.replace(/\D/g, '') })} required />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || d.codigo.length !== 6}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function CambiarEstado({ clienteId, razonSocial, mes, t, onCerrar, onListo }: PropsDialogo & { clienteId: string; razonSocial: string; mes: DetallePeriodo; t: Transicion }) {
  const [motivo, setMotivo] = useState('');
  const [numeroOrden, setNumero] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const codigo = error?.datos.codigo;
  const efecto =
    t.hacia === 'EN_REVISION_HUMANA'
      ? 'El mes pasará al contador para su validación y quedará en modo solo lectura para el practicante hasta que sea devuelto o validado.'
      : t.hacia === 'VALIDADO'
        ? 'El periodo quedará validado y listo para presentar el FV 621 en SUNAT.'
        : t.hacia === 'DECLARADO'
          ? 'El periodo quedará cerrado en modo solo lectura. Márcalo solo después de presentar el Formulario Virtual 621 en SUNAT.'
          : 'El estado del mes se actualizará en el resumen y en el historial.';
  return (
    <Modal titulo={`${t.accion} · ${nombrePeriodo(mes.anioMes)}`} onCerrar={onCerrar} confirmarDescarte={Boolean(motivo.trim())}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await enviar(() => api<{ mensaje: string }>('POST', `/empresas/${clienteId}/periodos/${mes.anioMes}/transiciones`, {
          hacia: t.hacia, motivo: motivo || undefined, numeroOrden: numeroOrden || undefined, confirmarPendientes: confirmar || undefined,
        }));
        if (r) onListo(r.mensaje);
      }}>
        <Aviso tipo="info" titulo={razonSocial}>
          <span>Periodo: <strong>{nombrePeriodo(mes.anioMes)}</strong> · Cambio: <strong>{nombreEstado(t.desde)} → {nombreEstado(t.hacia)}</strong>.</span>
          <div style={{ marginTop: 4 }}>{efecto}</div>
        </Aviso>
        {codigo === 'COMPRAS_POR_REVISAR' ? (
          <Aviso tipo="atencion">
            {error?.message} <Link to={`/empresas/${clienteId}/comprobantes/compras?estado=POR_REVISAR`}>Revisar las compras</Link>
            <label className="casilla-confirmar"><input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} /> Enviar de todas formas con {String(error?.datos.pendientes)} {error?.datos.pendientes === 1 ? 'compra' : 'compras'} por revisar</label>
          </Aviso>
        ) : codigo === 'DISCREPANCIAS_SUNAT' ? (
          <Aviso tipo="error">{error?.message} <Link to={`/empresas/${clienteId}/liquidacion`}>Ver la liquidación</Link></Aviso>
        ) : error && <Aviso tipo="error">{error.message}</Aviso>}
        {t.hacia === 'DECLARADO' && (
          <Campo etiqueta="Número de orden (opcional)"><input className="mono" value={numeroOrden} onChange={(e) => setNumero(e.target.value)} maxLength={20} /></Campo>
        )}
        <Campo etiqueta={t.exigeMotivo || confirmar ? 'Motivo' : 'Comentario (opcional)'} error={error?.errorDe('motivo')}
          ayuda={confirmar ? 'Explica por qué se envía con compras por revisar. Queda en la bitácora.' : undefined}>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} required={t.exigeMotivo || confirmar} />
        </Campo>
        <div className="acciones-modal">
          <button type="button" className="boton boton-secundario" onClick={onCerrar}>Cancelar</button>
          <button className="boton" disabled={enviando || ((t.exigeMotivo || confirmar) && !motivo.trim())}>{confirmar ? 'Enviar con compras por revisar' : t.accion}</button>
        </div>
      </form>
    </Modal>
  );
}
