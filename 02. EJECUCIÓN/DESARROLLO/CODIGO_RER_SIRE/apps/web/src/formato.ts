import { NOMBRE_ESTADO, type EstadoPeriodo } from '@rer/compartido';
import { useEffect, type KeyboardEvent } from 'react';

const ZONA = 'America/Lima';

export function fechaHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-PE', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Fecha AAAA-MM-DD (sin hora) → dd/mm/aaaa */
export function fecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function hoyLima(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date());
}

export function diasHasta(iso: string): number {
  const hoy = new Date(`${hoyLima()}T00:00:00`);
  const dia = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Math.round((dia.getTime() - hoy.getTime()) / 86_400_000);
}

export function nombreEstado(estado: string): string {
  return NOMBRE_ESTADO[estado as EstadoPeriodo] ?? estado;
}

/** Formato numérico uniforme con dos decimales (H-17). */
export function soles(valor: number | string | null | undefined): string {
  const limpio = typeof valor === 'string' ? Number(valor.replace(/,/g, '')) : (valor ?? 0);
  const numero = Number.isFinite(limpio) ? limpio : 0;
  return numero.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Moneda uniforme con dos decimales: «S/ 1,234.56» para PEN o código para extranjera (H-17). */
export function formatoMoneda(valor: number | string | null | undefined, moneda = 'PEN'): string {
  const codigo = (moneda || 'PEN').trim().toUpperCase();
  const prefijo = codigo === 'PEN' ? 'S/' : codigo;
  return `${prefijo} ${soles(valor)}`;
}

/** Normaliza texto quitando tildes, minúsculas y espacios repetidos (H-10, H-19). */
export function normalizarTexto(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Actualiza el título del documento por vista (H-22). */
export function useTitulo(vista: string) {
  useEffect(() => {
    document.title = vista ? `${vista} · Vértice Contable` : 'RER Control · Vértice Contable';
  }, [vista]);
}

/** Patrón WAI-ARIA Tabs con flechas Izquierda/Derecha/Inicio/Fin (H-23). */
export function navegarPestanas<T extends string>(
  e: KeyboardEvent<HTMLElement>,
  valores: readonly T[],
  actual: T,
  elegir: (nuevo: T) => void,
) {
  const idx = valores.indexOf(actual);
  if (idx < 0) return;
  let sig = -1;
  if (e.key === 'ArrowRight') sig = (idx + 1) % valores.length;
  else if (e.key === 'ArrowLeft') sig = (idx - 1 + valores.length) % valores.length;
  else if (e.key === 'Home') sig = 0;
  else if (e.key === 'End') sig = valores.length - 1;
  if (sig < 0) return;
  e.preventDefault();
  elegir(valores[sig]);
  const lista = e.currentTarget.closest('[role="tablist"]');
  const botones = lista?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  botones?.[sig]?.focus();
}

/** Etiquetas comprensibles para claves técnicas del archivo original de SIRE (OBS-19). */
export const ETIQUETAS_ORIGEN_SIRE: Record<string, string> = {
  RUC: 'RUC del contribuyente',
  Ruc: 'RUC del contribuyente',
  'Razon Social': 'Razón social del contribuyente',
  'Apellidos y Nombres o Razón social': 'Razón social del contribuyente',
  Periodo: 'Periodo tributario (AAAAMM)',
  'CAR SUNAT': 'Código de Anotación de Registro (CAR SUNAT)',
  'Fecha de emisión': 'Fecha de emisión',
  'Fecha Vcto/Pago': 'Fecha de vencimiento o pago',
  'Tipo CP/Doc.': 'Tipo de comprobante (código SUNAT)',
  'Serie del CDP': 'Serie del comprobante',
  'Nro CP o Doc. Nro Inicial (Rango)': 'Número del comprobante',
  'Nro Final (Rango)': 'Número final del rango',
  'Tipo Doc Identidad': 'Tipo de documento de identidad',
  'Nro Doc Identidad': 'RUC o documento de contraparte',
  'Apellidos Nombres/ Razón Social': 'Proveedor o cliente',
  'BI Gravado DG': 'Base imponible · Destino gravado (DG)',
  'IGV / IPM DG': 'IGV / IPM · Destino gravado (DG)',
  'BI Gravado DGNG': 'Base imponible · Destino mixto (DGNG)',
  'IGV / IPM DGNG': 'IGV / IPM · Destino mixto (DGNG)',
  'BI Gravado DNG': 'Base imponible · Destino no gravado (DNG)',
  'IGV / IPM DNG': 'IGV / IPM · Destino no gravado (DNG)',
  'Valor Adq. NG': 'Valor de adquisiciones no gravadas',
  'BI Gravada': 'Base imponible gravada',
  'Dscto BI': 'Descuento de base imponible',
  'IGV / IPM': 'IGV / IPM',
  'Dscto IGV / IPM': 'Descuento de IGV / IPM',
  'Mto Exonerado': 'Monto exonerado',
  'Mto Inafecto': 'Monto inafecto',
  'Valor Facturado Exportación': 'Valor facturado de exportación',
  'Otros Trib/ Cargos': 'Otros tributos y cargos',
  'Otros Tributos': 'Otros tributos y cargos',
  'Total CP': 'Importe total del comprobante',
  Moneda: 'Moneda de emisión',
  'Tipo de Cambio': 'Tipo de cambio SUNAT',
  'Tipo Cambio': 'Tipo de cambio SUNAT',
  'Fecha Emisión Doc Modificado': 'Fecha del comprobante modificado',
  'Tipo CP Modificado': 'Tipo de comprobante modificado',
  'Serie CP Modificado': 'Serie del comprobante modificado',
  'Nro CP Modificado': 'Número del comprobante modificado',
  'Est. Comp.': 'Estado del comprobante en SUNAT',
  'Est. Comp': 'Estado del comprobante en SUNAT',
  Incal: 'Indicador de cálculo / inconsistencia SUNAT (Incal)',
  IMB: 'Impuesto a la Materia / Indicador IMB',
  CLU: 'Campo de libre utilización (CLU)',
  'DAM / CP': 'Declaración Aduanera de Mercancías (DAM)',
  'Clasif de Bss y Sss': 'Clasificación de bienes y servicios',
  'Tipo de Nota': 'Tipo de nota de crédito o débito',
  'Tipo Operación': 'Tipo de operación SUNAT',
};

export function etiquetaOrigenSire(clave: string): string {
  return ETIQUETAS_ORIGEN_SIRE[clave] ?? clave;
}

export const EVENTOS: Record<string, string> = {
  LOGIN_CORRECTO: 'Ingresó al sistema',
  LOGIN_FALLIDO: 'Intento de ingreso fallido',
  CUENTA_BLOQUEADA: 'Cuenta bloqueada por intentos fallidos',
  SEGUNDO_FACTOR_ACTIVADO: 'Activó el código de verificación',
  SEGUNDO_FACTOR_FALLIDO: 'Código de verificación incorrecto',
  SESION_CERRADA: 'Cerró sesión',
  SESION_VENCIDA: 'Sesión cerrada por inactividad',
  REFRESCO_REUTILIZADO: 'Sesiones cerradas por posible robo de sesión',
  CONTRASENA_CAMBIADA: 'Cambió su contraseña',
  RECUPERACION_SOLICITADA: 'Pidió recuperar su contraseña',
  USUARIO_CREADO: 'Creó un usuario',
  USUARIO_EDITADO: 'Editó un usuario',
  USUARIO_DESACTIVADO: 'Desactivó un usuario',
  USUARIO_REACTIVADO: 'Reactivó un usuario',
  ROL_ASIGNADO: 'Asignó un rol',
  ROL_QUITADO: 'Quitó un rol',
  ACCION_DENEGADA: 'Acción no permitida',
  EMPRESA_REGISTRADA: 'Registró la empresa',
  EMPRESA_EDITADA: 'Editó los datos de la empresa',
  EMPRESA_BAJA: 'Dio de baja la empresa',
  EMPRESA_REACTIVADA: 'Reactivó la empresa',
  ASIGNACION_CREADA: 'Asignó la empresa',
  ASIGNACION_RETIRADA: 'Retiró una asignación',
  CREDENCIAL_REGISTRADA: 'Registró las credenciales SIRE',
  CREDENCIAL_REEMPLAZADA: 'Reemplazó las credenciales SIRE',
  CREDENCIAL_ELIMINADA: 'Se eliminaron las credenciales SIRE',
  PERIODO_CREADO: 'Abrió el mes',
  PERIODO_ESTADO_CAMBIADO: 'Cambió el estado del mes',
  LOTE_CARGADO: 'Cargó comprobantes',
  LOTE_RECHAZADO: 'Archivo rechazado',
  LOTE_DESCARTADO: 'Canceló una carga',
  DESCARGA_SIRE_SOLICITADA: 'Pidió la descarga a SIRE',
  DESCARGA_SIRE_RECIBIDA: 'Recibió el archivo de SIRE',
  DESCARGA_SIRE_FALLIDA: 'La descarga de SIRE falló',
  USO_CREDENCIAL: 'Se usaron las credenciales SIRE',
  PRUEBA_CONEXION_SIRE: 'Probó la conexión con SIRE',
  COMPROBANTE_CONTABILIZADO: 'Contabilizó un comprobante',
  COMPROBANTE_EXCLUIDO: 'Excluyó un comprobante',
  COMPROBANTE_POR_REVISAR: 'Devolvió un comprobante a «Por revisar»',
  COMPROBANTE_ELIMINADO: 'Eliminó un comprobante',
  REGLAS_APLICADAS: 'Aplicó las reglas del mes',
  REGLA_PROPUESTA: 'Propuso una versión de regla',
  REGLA_APROBADA: 'Aprobó una versión de regla',
  REGLA_RECHAZADA: 'Rechazó una versión de regla',
  PROVEEDOR_OBSERVADO_AGREGADO: 'Agregó un proveedor observado',
  PROVEEDOR_OBSERVADO_RETIRADO: 'Retiró un proveedor observado',
  LIQUIDACION_GUARDADA: 'Guardó los datos de la liquidación',
  LISTA_EXPORTADA: 'Exportó una lista a Excel',
  ENVIO_CON_PENDIENTES: 'Envió a revisión con compras por revisar',
};
