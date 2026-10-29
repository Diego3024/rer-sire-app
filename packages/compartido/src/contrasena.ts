// Reglas de contraseña del A09 §3: mínimo 10 caracteres y no estar entre las más comunes.

export const LONGITUD_MINIMA_CONTRASENA = 10;

const COMUNES = new Set(
  [
    '1234567890', '12345678910', '0123456789', '1111111111', '0000000000', '1234512345', '9876543210',
    'qwertyuiop', 'asdfghjkl1', 'qwerty1234', '1q2w3e4r5t', 'zxcvbnm123', 'abcdefghij', 'abc1234567',
    'password12', 'password123', 'password1234', 'contrasena', 'contraseña', 'contrasena1', 'contraseña1',
    'contrasena123', 'contraseña123', 'iloveyou12', 'princesa12', 'teamo12345', 'tequiero123',
    'peru123456', 'perú123456', 'lima123456', 'arriba peru', 'arribaperu', 'arribaperu1', 'alianzalima',
    'universitario', 'sportingcristal', 'futbol1234', 'chocolate1', 'superman12', 'batman1234',
    'administrador', 'admin12345', 'admin123456', 'administrator', 'bienvenido', 'bienvenido1', 'bienvenida1',
    'estudioabc', 'estudioabc1', 'contador123', 'contabilidad', 'contabilidad1', 'sunat12345', 'sunat2026',
    'clavesol123', 'practicante', 'practicante1', 'rersire2026', 'cambiar123', 'cambiame123', 'temporal123',
    'qwerty123456', 'passw0rd123', 'p@ssw0rd123', 'welcome123', 'football12', 'monkey1234', 'dragon1234',
  ].map((c) => c.toLowerCase()),
);

/** Devuelve el motivo del rechazo o null si la contraseña cumple las reglas. */
export function revisarContrasena(contrasena: string): string | null {
  if (contrasena.length < LONGITUD_MINIMA_CONTRASENA) {
    return `La contraseña debe tener al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres.`;
  }
  const normal = contrasena.toLowerCase();
  if (COMUNES.has(normal) || /^(.)\1+$/.test(contrasena) || /^\d+$/.test(contrasena)) {
    return 'Esa contraseña es muy común o fácil de adivinar. Elige otra.';
  }
  return null;
}
