import { nombrePeriodo, type DatosManualesLiquidacion } from '@rer/compartido';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ErrorApi } from '../api';
import { useAvisos } from '../componentes/avisos';
import { Aviso, Ayuda, Cargando, Insignia, Migas } from '../componentes/ui';
import { fechaHora, nombreEstado, useTitulo } from '../formato';
import { useSesion } from '../sesion';
import './liquidacion.css';

interface Casilla {
  codigo: string;
  nombre: string;
  grupo: string;
  valor: number;
  sunat: number | null;
  diferencia: number | null;
  critica: boolean;
}

interface Liquidacion {
  estado: string;
  editable: boolean;
  casillas: Casilla[];
  saldoFavorSiguiente: number;
  totalAPagar: number;
  prorrata: number | null;
  manuales: DatosManualesLiquidacion;
  comparadas: number;
  criticas: number;
  alertas: string[];
  conteo: { compras: number; ventas: number; comprasPorRevisar: number; ventasPorRevisar: number };
  actualizadoPor: string | null;
  actualizadoEn: string | null;
}

const MANUALES: Array<[keyof DatosManualesLiquidacion, string, string]> = [
  ['saldoFavorAnterior', '145', 'Saldo a favor del mes anterior'],
  ['percepcionesMes', '171', 'Percepciones del mes'],
  ['percepcionesAnteriores', '168', 'Percepciones de meses anteriores'],
  ['retencionesMes', '179', 'Retenciones del mes'],
  ['retencionesAnteriores', '176', 'Retenciones de meses anteriores'],
  ['pagosPrevios', '185', 'Pagos previos del IGV'],
  ['intereses', '187', 'Intereses moratorios'],
];
const GRUPOS = ['Ventas', 'Compras', 'Resultado del IGV', 'Percepciones y retenciones', 'Renta RER'];

const soles = (n: number) => n.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** A17 · Liquidación del Formulario Virtual 621 (RF-13) y contraste casilla por casilla con SUNAT (RF-14). */
export function Liquidacion() {
  const { id } = useParams();
  const { periodo, puede } = useSesion();
  const avisar = useAvisos();
  const [datos, setDatos] = useState<Liquidacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [empresa, setEmpresa] = useState<{ razonSocial: string; estado: string } | null>(null);
  const [manuales, setManuales] = useState<Record<string, string>>({});
  const [sunat, setSunat] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);
  const base = `/empresas/${id}/periodos/${periodo}`;

  useTitulo(`Liquidación · ${nombrePeriodo(periodo)}`);

  const tomar = (l: Liquidacion) => {
    setDatos(l);
    setManuales(Object.fromEntries(MANUALES.map(([clave]) => [clave, l.manuales[clave] ? String(l.manuales[clave]) : ''])));
    setSunat(Object.fromEntries(l.casillas.filter((c) => c.sunat !== null).map((c) => [c.codigo, String(c.sunat)])));
  };

  const cargar = useCallback(async () => {
    setError(null);
    try {
      tomar(await api<Liquidacion>('GET', `${base}/liquidacion`));
    } catch (e) {
      setDatos(null);
      setError((e as Error).message);
    }
  }, [base]);

  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    api<{ razonSocial: string; estado: string }>('GET', `/empresas/${id}`).then(setEmpresa).catch(() => setEmpresa(null));
  }, [id]);

  const empresaActiva = empresa ? empresa.estado === 'ACTIVO' : true;
  const puedeEditar = empresaActiva && !!datos?.editable && puede('calculo.comparar') && (datos.estado !== 'EN_REVISION_HUMANA' || puede('periodo.validar'));
  const motivoSoloLectura = !datos || puedeEditar
    ? null
    : !empresaActiva
      ? 'La empresa está dada de baja: la liquidación es de solo lectura.'
      : !puede('calculo.comparar')
        ? 'Tu rol es de solo lectura: puedes consultar la liquidación pero no modificarla.'
        : datos.editable
          ? 'El mes está en revisión: solo el contador puede cambiar la liquidación.'
          : 'El mes ya está validado o declarado: la liquidación es de solo lectura.';

  const guardar = async () => {
    setGuardando(true);
    try {
      const cuerpo = {
        manuales: Object.fromEntries(MANUALES.map(([clave]) => [clave, Number(manuales[clave] || 0)])),
        sunat: Object.fromEntries(Object.entries(sunat).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)])),
      };
      const l = await api<Liquidacion>('PUT', `${base}/liquidacion`, cuerpo);
      tomar(l);
      avisar({ tipo: l.criticas ? 'error' : 'exito', texto: l.criticas ? `Guardado. Hay ${l.criticas} ${l.criticas === 1 ? 'casilla' : 'casillas'} con más de S/ 1 de diferencia frente a SUNAT.` : 'Liquidación guardada.' });
    } catch (e) {
      avisar({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo guardar.' });
    } finally {
      setGuardando(false);
    }
  };

  const valor = (codigo: string) => datos?.casillas.find((c) => c.codigo === codigo)?.valor ?? 0;

  return (
    <div className="liquidacion">
      <Migas pasos={[
        { texto: puede('cartera.asignar') ? 'Empresas' : 'Mis empresas', a: '/empresas' },
        { texto: empresa?.razonSocial ?? '…', a: `/empresas/${id}` },
        { texto: `Liquidación · ${nombrePeriodo(periodo)}` },
      ]} />
      <div className="encabezado">
        <div>
          <h1>Liquidación del FV 621 · {nombrePeriodo(periodo)}</h1>
          <p className="texto-suave">
            Calculada con las compras y ventas contabilizadas, en soles enteros por casilla.
            <Ayuda titulo="Cómo se calcula">
              <span>IGV: la casilla 101 es la base de ventas por 18 % y la 108 la base de compras por 18 %. 140 = 131 − 178 y 184 = 140 − 145.</span>
              <span>Renta RER: 301 son los ingresos netos del mes y 312 es el 1.5 %.</span>
              <span>Escribe lo que muestra SUNAT en cada casilla: más de S/ 1 de diferencia es una <b>discrepancia crítica</b> y el contador no puede validar el mes hasta resolverla.</span>
            </Ayuda>
          </p>
        </div>
        <div className="botones">
          <Link className="boton boton-secundario" to={`/empresas/${id}/comprobantes/compras`}>Compras</Link>
          <Link className="boton boton-secundario" to={`/empresas/${id}/comprobantes/ventas`}>Ventas</Link>
        </div>
      </div>

      {error && (
        <Aviso tipo="error">
          {error}{' '}
          <Link to={`/empresas/${id}`}>Ir a la ficha de la empresa</Link>
        </Aviso>
      )}
      {!datos && !error && <Cargando />}
      {datos && (
        <>
          <div className="liquidacion-resumen">
            <div className="tarjeta">
              <span className="texto-suave">Estado del mes</span>
              <strong><Insignia estado={datos.estado} texto={nombreEstado(datos.estado)} /></strong>
              <small>{datos.conteo.compras} compras y {datos.conteo.ventas} ventas contabilizadas</small>
            </div>
            <div className="tarjeta">
              <span className="texto-suave">IGV a pagar (188)</span>
              <strong>S/ {soles(valor('188'))}</strong>
              {datos.saldoFavorSiguiente > 0 && <small>Saldo a favor para el mes siguiente: S/ {soles(datos.saldoFavorSiguiente)}</small>}
            </div>
            <div className="tarjeta">
              <span className="texto-suave">Renta RER (304)</span>
              <strong>S/ {soles(valor('304'))}</strong>
              <small>1.5 % de S/ {soles(valor('301'))}</small>
            </div>
            <div className={`tarjeta ${datos.criticas ? 'liquidacion-critica' : ''}`}>
              <span className="texto-suave">Comparación con SUNAT</span>
              <strong>{datos.comparadas === 0 ? 'Sin comparar' : datos.criticas ? `${datos.criticas} ${datos.criticas === 1 ? 'discrepancia' : 'discrepancias'}` : 'Cuadra'}</strong>
              <small>{datos.comparadas} {datos.comparadas === 1 ? 'casilla comparada' : 'casillas comparadas'}</small>
            </div>
          </div>

          {datos.alertas.map((a) => <Aviso key={a} tipo="atencion">{a}</Aviso>)}
          {datos.conteo.comprasPorRevisar === 0 && datos.conteo.ventasPorRevisar === 0 && (datos.conteo.compras + datos.conteo.ventas) > 0 && datos.editable && datos.estado !== 'EN_REVISION_HUMANA' && (
            <Aviso tipo="info">
              Todos los comprobantes del mes ya están decididos. Compara con SUNAT y vuelve a la{' '}
              <Link to={`/empresas/${id}`}>ficha de la empresa</Link> para enviar a revisión.
            </Aviso>
          )}
          {motivoSoloLectura && <Aviso>{motivoSoloLectura}</Aviso>}

          <section className="tarjeta">
            <h2>Datos que no vienen de SIRE</h2>
            <p className="texto-suave">Saldo a favor, percepciones, retenciones y pagos que el contador toma de la declaración anterior o de SUNAT.</p>
            <div className="liquidacion-manuales">
              {MANUALES.map(([clave, codigo, nombre]) => (
                <label key={clave} className="campo">
                  <span className="campo-etiqueta">{codigo} · {nombre}</span>
                  <input type="number" min="0" step="0.01" inputMode="decimal" value={manuales[clave] ?? ''} placeholder="0"
                    disabled={!puedeEditar} onChange={(e) => setManuales((m) => ({ ...m, [clave]: e.target.value }))} />
                </label>
              ))}
            </div>
          </section>

          <section className="tarjeta">
            <h2>Casillas del formulario</h2>
            <div className="tabla-contenedor">
              <table className="tabla tabla-compacta liquidacion-tabla">
                <thead><tr><th>Casilla</th><th>Concepto</th><th className="num">Calculado (S/)</th><th className="num">SUNAT (S/)</th><th className="num">Diferencia</th></tr></thead>
                {GRUPOS.map((g) => (
                  <tbody key={g}>
                    <tr className="liquidacion-grupo"><td colSpan={5}>{g}</td></tr>
                    {datos.casillas.filter((c) => c.grupo === g).map((c) => (
                      <tr key={c.codigo} className={c.critica ? 'liquidacion-fila-critica' : ''}>
                        <td className="mono" data-etiqueta="Casilla">{c.codigo}</td>
                        <td data-principal="true">{c.nombre}</td>
                        <td className="num" data-etiqueta="Calculado (S/)">{soles(c.valor)}</td>
                        <td className="num" data-etiqueta="SUNAT (S/)">
                          <input type="number" step="1" inputMode="numeric" aria-label={`Casilla ${c.codigo} según SUNAT`} className="liquidacion-sunat"
                            value={sunat[c.codigo] ?? ''} disabled={!puedeEditar} onChange={(e) => setSunat((s) => ({ ...s, [c.codigo]: e.target.value }))} />
                        </td>
                        <td className="num" data-etiqueta="Diferencia">
                          {c.diferencia === null ? '—' : c.critica
                            ? <span className="texto-alerta">{soles(c.diferencia)} · crítica</span>
                            : c.diferencia === 0 ? <span className="ok">Cuadra</span> : <span>{soles(c.diferencia)} · redondeo</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
            {puedeEditar && (
              <div className="botones">
                <button type="button" className="boton" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar y comparar'}</button>
              </div>
            )}
            {datos.actualizadoEn && <p className="texto-suave">Último cambio: {fechaHora(datos.actualizadoEn)} por {datos.actualizadoPor}.</p>}
          </section>
        </>
      )}
    </div>
  );
}
