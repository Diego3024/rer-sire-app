// Esquemas de entrada de la API (paso 5 del A09 §5). La pantalla usa los mismos.
import { z } from 'zod';
import { revisarContrasena } from './contrasena';
import { ESTADOS_PERIODO, anioMesValido } from './periodo';
import { ROLES } from './permisos';
import { rucValido } from './ruc';

const texto = (max: number) => z.string().trim().min(1, 'Campo obligatorio').max(max, `Máximo ${max} caracteres`);
const correo = z.string().trim().toLowerCase().email('Correo no válido').max(160);
const codigo = z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos');
const motivo = texto(500);

export const contrasenaNueva = z.string().superRefine((valor, ctx) => {
  const error = revisarContrasena(valor);
  if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
});

export const esquemaIngreso = z.object({ correo, contrasena: z.string().min(1).max(200) });
export const esquemaCodigo = z.object({ codigo });
export const esquemaPrimeraContrasena = z.object({ nueva: contrasenaNueva });
export const esquemaRecuperacion = z.object({ correo });
export const esquemaRestablecer = z.object({ token: z.string().min(20).max(200), nueva: contrasenaNueva });
export const esquemaCambioContrasena = z.object({ actual: z.string().min(1).max(200), nueva: contrasenaNueva });

const roles = z.array(z.enum(ROLES)).min(1, 'Elige al menos un rol').transform((r) => [...new Set(r)]);
export const esquemaCrearUsuario = z.object({ nombre: texto(120), correo, roles });
export const esquemaEditarUsuario = z
  .object({ nombre: texto(120).optional(), estado: z.enum(['ACTIVO', 'INACTIVO']).optional() })
  .refine((v) => v.nombre !== undefined || v.estado !== undefined, 'No hay cambios');
export const esquemaRoles = z.object({ roles });

export const ruc = z.string().trim().refine(rucValido, 'RUC no válido: revisa los 11 dígitos');
export const anioMes = z.string().refine(anioMesValido, 'Periodo no válido (AAAAMM)');

export const esquemaCrearEmpresa = z.object({
  ruc,
  razonSocial: texto(200),
  domicilioFiscal: z.string().trim().max(250).optional().transform((v) => v || undefined),
});
export const esquemaEditarEmpresa = z
  .object({ razonSocial: texto(200).optional(), domicilioFiscal: z.string().trim().max(250).optional() })
  .refine((v) => v.razonSocial !== undefined || v.domicilioFiscal !== undefined, 'No hay cambios');
export const esquemaBaja = z.object({
  fechaBaja: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida'),
  motivo,
});
export const esquemaMotivo = z.object({ motivo });

export const esquemaAsignar = z.object({
  usuarioId: z.string().uuid(),
  tipo: z.enum(['TITULAR', 'APOYO']),
  motivo,
});

export const esquemaCredencialSire = z.object({
  clientId: texto(200),
  clientSecret: texto(200),
  usuarioSol: texto(20),
  claveSol: texto(100),
  codigo,
});

export const esquemaCrearPeriodo = z.object({ anioMes });
export const esquemaTransicion = z.object({
  hacia: z.enum(ESTADOS_PERIODO),
  motivo: z.string().trim().max(500).optional(),
  numeroOrden: z.string().trim().max(20).optional(),
  confirmarPendientes: z.boolean().optional(),
});

const importeManual = z.coerce.number().min(0, 'No puede ser negativo').max(99999999, 'Importe demasiado alto');
export const esquemaLiquidacion = z.object({
  manuales: z.object({
    saldoFavorAnterior: importeManual,
    percepcionesMes: importeManual,
    percepcionesAnteriores: importeManual,
    retencionesMes: importeManual,
    retencionesAnteriores: importeManual,
    pagosPrevios: importeManual,
    intereses: importeManual,
  }),
  sunat: z.record(z.string().regex(/^\d{3}$/), z.coerce.number().min(-99999999).max(99999999)),
});

export type Ingreso = z.infer<typeof esquemaIngreso>;
export type CrearUsuario = z.infer<typeof esquemaCrearUsuario>;
export type CrearEmpresa = z.infer<typeof esquemaCrearEmpresa>;
export type Asignar = z.infer<typeof esquemaAsignar>;
export type CredencialSire = z.infer<typeof esquemaCredencialSire>;
export type TransicionPedida = z.infer<typeof esquemaTransicion>;
export type GuardarLiquidacion = z.infer<typeof esquemaLiquidacion>;
