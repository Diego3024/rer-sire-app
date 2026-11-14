// Matriz de permisos del A09 §4 (v1.1, SC-01). La API la aplica en cada operación;
// la pantalla solo la usa para armar el menú.

export const ROLES = ['PRACTICANTE', 'CONTADOR', 'ADMINISTRADOR'] as const;
export type Rol = (typeof ROLES)[number];

export const NOMBRE_ROL: Record<Rol, string> = {
  PRACTICANTE: 'Practicante',
  CONTADOR: 'Contador',
  ADMINISTRADOR: 'Administrador',
};

export const PERMISOS = {
  'usuarios.gestionar': ['ADMINISTRADOR'],
  'usuarios.ver': ['CONTADOR', 'ADMINISTRADOR'],
  'empresas.ver': ['PRACTICANTE', 'CONTADOR', 'ADMINISTRADOR'],
  'empresas.gestionar': ['ADMINISTRADOR'],
  'cartera.asignar': ['CONTADOR', 'ADMINISTRADOR'],
  'credenciales.registrar': ['CONTADOR', 'ADMINISTRADOR'],
  'datos.obtener': ['PRACTICANTE', 'CONTADOR'],
  'comprobantes.decidir': ['PRACTICANTE', 'CONTADOR'],
  'comprobantes.exportar': ['PRACTICANTE', 'CONTADOR'],
  'calculo.comparar': ['PRACTICANTE', 'CONTADOR'],
  'periodo.crear': ['PRACTICANTE', 'CONTADOR'],
  'periodo.enviar': ['PRACTICANTE', 'CONTADOR'],
  'periodo.validar': ['CONTADOR'],
  'reglas.configurar': ['CONTADOR', 'ADMINISTRADOR'],
  'reglas.aprobar': ['CONTADOR'],
  'bitacora.ver': ['PRACTICANTE', 'CONTADOR', 'ADMINISTRADOR'],
} as const satisfies Record<string, readonly Rol[]>;

export type Permiso = keyof typeof PERMISOS;

/** Un usuario con varios roles recibe la unión de sus permisos. */
export function permisosDe(roles: readonly Rol[]): Permiso[] {
  return (Object.keys(PERMISOS) as Permiso[]).filter((p) =>
    (PERMISOS[p] as readonly Rol[]).some((r) => roles.includes(r)),
  );
}

export function tienePermiso(roles: readonly Rol[], permiso: Permiso): boolean {
  return (PERMISOS[permiso] as readonly Rol[]).some((r) => roles.includes(r));
}

/** Contador y Administrador ven toda la cartera; el practicante, solo sus empresas. */
export function veTodaLaCartera(roles: readonly Rol[]): boolean {
  return roles.includes('CONTADOR') || roles.includes('ADMINISTRADOR');
}

/** Segundo factor obligatorio para Contador y Administrador (A09 F-02). */
export function exigeSegundoFactor(roles: readonly Rol[]): boolean {
  return roles.includes('CONTADOR') || roles.includes('ADMINISTRADOR');
}
