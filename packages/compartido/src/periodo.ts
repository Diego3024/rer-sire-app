import type { Permiso } from './permisos';

export const ESTADOS_PERIODO = [
  'PENDIENTE',
  'PROCESADO_CON_OBSERVACIONES',
  'EN_REVISION_HUMANA',
  'VALIDADO',
  'DECLARADO',
] as const;
export type EstadoPeriodo = (typeof ESTADOS_PERIODO)[number];

export const NOMBRE_ESTADO: Record<EstadoPeriodo, string> = {
  PENDIENTE: 'Pendiente',
  PROCESADO_CON_OBSERVACIONES: 'Procesado con observaciones',
  EN_REVISION_HUMANA: 'En revisión',
  VALIDADO: 'Validado',
  DECLARADO: 'Declarado',
};

export interface Transicion {
  desde: EstadoPeriodo;
  hacia: EstadoPeriodo;
  accion: string;
  permiso: Permiso;
  exigeMotivo: boolean;
}

/** Transiciones que una persona puede pedir (A05 §5.4). Pendiente → Procesado lo hace el sistema. */
export const TRANSICIONES: readonly Transicion[] = [
  { desde: 'PENDIENTE', hacia: 'EN_REVISION_HUMANA', accion: 'Enviar a revisión', permiso: 'periodo.enviar', exigeMotivo: false },
  { desde: 'PROCESADO_CON_OBSERVACIONES', hacia: 'EN_REVISION_HUMANA', accion: 'Enviar a revisión', permiso: 'periodo.enviar', exigeMotivo: false },
  { desde: 'EN_REVISION_HUMANA', hacia: 'VALIDADO', accion: 'Validar', permiso: 'periodo.validar', exigeMotivo: false },
  { desde: 'EN_REVISION_HUMANA', hacia: 'PROCESADO_CON_OBSERVACIONES', accion: 'Devolver con observaciones', permiso: 'periodo.validar', exigeMotivo: true },
  { desde: 'VALIDADO', hacia: 'DECLARADO', accion: 'Marcar como declarado', permiso: 'periodo.validar', exigeMotivo: false },
  { desde: 'VALIDADO', hacia: 'EN_REVISION_HUMANA', accion: 'Reabrir', permiso: 'periodo.validar', exigeMotivo: true },
  { desde: 'DECLARADO', hacia: 'EN_REVISION_HUMANA', accion: 'Reabrir (rectificatoria)', permiso: 'periodo.validar', exigeMotivo: true },
];

export function buscarTransicion(desde: EstadoPeriodo, hacia: EstadoPeriodo): Transicion | undefined {
  return TRANSICIONES.find((t) => t.desde === desde && t.hacia === hacia);
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

export function anioMesValido(anioMes: string): boolean {
  return /^\d{4}(0[1-9]|1[0-2])$/.test(anioMes);
}

/** 202607 → «Julio 2026» */
export function nombrePeriodo(anioMes: string): string {
  const mes = MESES[Number(anioMes.slice(4, 6)) - 1] ?? '';
  return `${mes.charAt(0).toUpperCase()}${mes.slice(1)} ${anioMes.slice(0, 4)}`;
}

/** Mes que se abre en una fecha: el día 1 se abre el mes que acaba de cerrar (igual que periodo_a_abrir en la base). */
export function periodoAAbrir(fecha: Date): string {
  const anio = fecha.getFullYear();
  const mes = fecha.getMonth();
  const previo = new Date(anio, mes - 1, 1);
  return `${previo.getFullYear()}${String(previo.getMonth() + 1).padStart(2, '0')}`;
}
