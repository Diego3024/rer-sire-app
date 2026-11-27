import { NOMBRE_ESTADO, type EstadoPeriodo } from '@rer/compartido';

const ZONA = 'America/Lima';

export function fechaHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-PE', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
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
