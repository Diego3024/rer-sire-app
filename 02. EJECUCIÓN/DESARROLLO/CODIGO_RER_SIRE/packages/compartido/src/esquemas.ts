// Esquemas de entrada de la API (paso 5 del A09 §5). La pantalla usa los mismos.
import { z } from 'zod';
import { revisarContrasena } from './contrasena';
import { ESTADOS_PERIODO, anioMesValido } from './periodo';
import { ROLES } from './permisos';
import { rucValido } from './ruc';

const texto = (max: number) => z.string().trim().min(1, 'Campo obligatorio').max(max, `Máximo ${max} caracteres`);

export const LIMITES = { razonSocial: 150, domicilioFiscal: 200, nombreUsuario: 120, motivo: 500 } as const;
const ESPECIALES_SEGUIDOS = 3;

/**
 * Revisa un texto que escribe una persona: acepta tildes, ñ y signos comunes (. , & - ' ( ) / # ° y otros),
 * pero no textos hechos solo de símbolos, más de 3 símbolos seguidos, más símbolos que letras y números,
 * ni los signos < > ni caracteres invisibles. Devuelve el mensaje de error o null.
 */
export function revisarTexto(valor: string): string | null {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF<>]/.test(valor)) {
    return 'No uses los signos < > ni caracteres especiales invisibles';
  }
  const letras = (valor.match(/\p{L}/gu) ?? []).length;
  const alfanumericos = (valor.match(/[\p{L}\p{N}]/gu) ?? []).length;
  const especiales = (valor.match(/[^\p{L}\p{N}\s]/gu) ?? []).length;
  if (letras < 2) return 'Escribe al menos dos letras';
  if (new RegExp(`[^\\p{L}\\p{N}\\s]{${ESPECIALES_SEGUIDOS + 1},}`, 'u').test(valor)) return `No pongas más de ${ESPECIALES_SEGUIDOS} símbolos seguidos`;
  if (especiales > alfanumericos) return 'El texto tiene demasiados símbolos';
  return null;
}

/** Texto obligatorio, con los espacios repetidos unidos en uno, hasta `max` caracteres y revisado con `revisarTexto`. */
export const textoLegible = (max: number) => z.string()
  .transform((v) => v.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1, 'Campo obligatorio').max(max, `Máximo ${max} caracteres`)
    .superRefine((v, ctx) => {
      const error = revisarTexto(v);
      if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
    }));
const textoLegibleOpcional = (max: number) => z.string()
  .transform((v) => v.replace(/\s+/g, ' ').trim())
  .pipe(z.string().max(max, `Máximo ${max} caracteres`)
    .superRefine((v, ctx) => {
      const error = v ? revisarTexto(v) : null;
      if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
    }));
const correo = z.string().trim().toLowerCase().email('Correo no válido').max(160);
const codigo = z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos');
const motivo = textoLegible(LIMITES.motivo);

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
export const esquemaCrearUsuario = z.object({ nombre: textoLegible(LIMITES.nombreUsuario), correo, roles });
export const esquemaEditarUsuario = z
  .object({ nombre: textoLegible(LIMITES.nombreUsuario).optional(), estado: z.enum(['ACTIVO', 'INACTIVO']).optional() })
  .refine((v) => v.nombre !== undefined || v.estado !== undefined, 'No hay cambios');
export const esquemaRoles = z.object({ roles });

export const ruc = z.string().trim().refine(rucValido, 'RUC no válido: revisa los 11 dígitos');
export const anioMes = z.string().refine(anioMesValido, 'Periodo no válido (AAAAMM)');

export const esquemaCrearEmpresa = z.object({
  ruc,
  razonSocial: textoLegible(LIMITES.razonSocial),
  domicilioFiscal: textoLegibleOpcional(LIMITES.domicilioFiscal).optional().transform((v) => v || undefined),
});
export const esquemaEditarEmpresa = z
  .object({ razonSocial: textoLegible(LIMITES.razonSocial).optional(), domicilioFiscal: textoLegibleOpcional(LIMITES.domicilioFiscal).optional() })
  .refine((v) => v.razonSocial !== undefined || v.domicilioFiscal !== undefined, 'No hay cambios');
function fechaIsoValida(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [anio, mes, dia] = v.split('-').map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export const esquemaBaja = z.object({
  fechaBaja: z.string().refine(fechaIsoValida, 'Fecha no válida'),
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
  motivo: textoLegibleOpcional(LIMITES.motivo).optional(),
  numeroOrden: z.string().trim().max(20).regex(/^[A-Za-z0-9-]*$/, 'Solo letras, números y guiones').optional(),
  confirmarPendientes: z.boolean().optional(),
});

const importeManual = z.coerce.number().finite('Importe no válido').min(0, 'No puede ser negativo').max(99999999, 'Importe demasiado alto');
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
  sunat: z.record(z.string().regex(/^\d{3}$/), z.coerce.number().finite('Importe no válido').min(-99999999).max(99999999)),
});

export type Ingreso = z.infer<typeof esquemaIngreso>;
export type CrearUsuario = z.infer<typeof esquemaCrearUsuario>;
export type CrearEmpresa = z.infer<typeof esquemaCrearEmpresa>;
export type Asignar = z.infer<typeof esquemaAsignar>;
export type CredencialSire = z.infer<typeof esquemaCredencialSire>;
export type TransicionPedida = z.infer<typeof esquemaTransicion>;
export type GuardarLiquidacion = z.infer<typeof esquemaLiquidacion>;
