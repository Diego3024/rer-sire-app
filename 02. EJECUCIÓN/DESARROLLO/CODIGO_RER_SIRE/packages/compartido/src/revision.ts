import { z } from 'zod';
import { revisarTexto } from './esquemas';
import { rucValido } from './ruc';

const legible = (v: string | undefined, ctx: z.RefinementCtx) => {
  const error = v ? revisarTexto(v) : null;
  if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
};

// A14 · Revisión de comprobantes y reglas que alertan (RF-09 a RF-12, RF-23).

export const ESTADOS_REVISION = ['POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA'] as const;
export type EstadoRevision = (typeof ESTADOS_REVISION)[number];

export const NOMBRE_ESTADO_REVISION: Record<EstadoRevision, string> = {
  POR_REVISAR: 'Por revisar',
  CONTABILIZADA: 'Contabilizada',
  EXCLUIDA: 'Excluida',
};

export const SEVERIDADES = ['CRITICA', 'ALTA', 'MEDIA', 'INFO'] as const;
export type Severidad = (typeof SEVERIDADES)[number];

export const NOMBRE_SEVERIDAD: Record<Severidad, string> = {
  CRITICA: 'Crítica',
  ALTA: 'Alta',
  MEDIA: 'Media',
  INFO: 'Informativa',
};

/** Motivos frecuentes que se ofrecen al excluir; la persona puede escribir otro. */
export const MOTIVOS_EXCLUSION = {
  COMPRA: [
    'No es gasto de la empresa',
    'Gasto personal del dueño',
    'Vehículo o bien que no está a nombre de la empresa',
    'Comprobante duplicado',
    'Corresponde a otro mes',
  ],
  VENTA: [
    'Venta que no es de la empresa',
    'Comprobante anulado',
    'Comprobante duplicado',
    'Corresponde a otro mes',
  ],
} as const;

const ids = z.array(z.string().uuid()).min(1, 'Elige al menos un comprobante').max(2000, 'Elige como máximo 2 000 comprobantes');

export const esquemaDecision = z
  .object({
    ids,
    estado: z.enum(ESTADOS_REVISION),
    motivo: z.string().trim().max(300, 'El motivo admite hasta 300 caracteres').superRefine(legible).optional(),
  })
  .refine((d) => d.estado !== 'EXCLUIDA' || (d.motivo ?? '').length >= 3, {
    message: 'Escribe el motivo de la exclusión',
    path: ['motivo'],
  });

export const esquemaEliminacion = z.object({
  ids,
  confirmacion: z.literal('ELIMINAR', { errorMap: () => ({ message: 'Confirma la eliminación escribiendo ELIMINAR' }) }),
});

export const esquemaVersionRegla = z.object({
  severidad: z.enum(SEVERIDADES),
  activa: z.boolean(),
  parametros: z.record(z.union([z.number().finite().nonnegative(), z.array(z.string().regex(/^\d{2}$/, 'Usa códigos de 2 dígitos')).max(20)])).default({}),
  motivo: z.string().trim().min(5, 'Explica por qué cambia la regla').max(500).superRefine(legible),
});

export const esquemaProveedorObservado = z.object({
  ruc: z.string().trim().regex(/^\d{11}$/, 'El RUC tiene 11 dígitos').refine(rucValido, 'RUC no válido: revisa los 11 dígitos'),
  condicion: z.enum(['NO HABIDO', 'NO HALLADO', 'BAJA DE OFICIO', 'BAJA DEFINITIVA', 'SUSPENSIÓN TEMPORAL']),
  fuente: z.string().trim().min(3, 'Indica de dónde sale el dato').max(120).superRefine(legible),
});
