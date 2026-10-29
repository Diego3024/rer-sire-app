# RER Control · Automatización del proceso RER y SIRE

Plataforma web del Estudio Contable ABC para preparar compras, ventas y la declaración mensual
(Formulario Virtual 621) de empresas del Régimen Especial de Renta. Proyecto del curso
Gestión de Proyectos de TI (UCSS 2026-2), línea base v1.1 con la SC-01 aprobada.

Arquitectura según el A05: monolito modular con worker, React + NestJS + PostgreSQL 16 con
Row Level Security. Modelo de datos según el A07.

## Avance por actividad del cronograma

| Actividad | Estado | Dónde está |
|---|---|---|
| A09 Autenticación, roles y accesos | Construida y probada | `apps/api/src/identidad`, `apps/api/src/comun/acceso.guard.ts`, `db/migraciones/001` y `002` |
| A10 Cartera de clientes y periodos | Construida y probada | `apps/api/src/cartera`, `apps/worker`, `db/migraciones/003` y `004` |
| A11 en adelante | Pendiente | — |

## Requisitos

- Node.js 22 (`nvm use 22`)
- Docker (PostgreSQL 16 y Mailpit, que recibe los correos de prueba)

## Cómo levantarlo

```bash
cp .env.example .env          # en local, poner COOKIE_SEGURA=false (sin HTTPS)
npm install
npm run db:levantar           # PostgreSQL en 127.0.0.1:5440 y Mailpit en http://127.0.0.1:8030
npm run db:reiniciar          # migraciones y datos de demostración
npm run build
npm run dev:api               # API en http://127.0.0.1:3100/api
npm run dev:worker            # tareas en segundo plano (apertura del mes el día 1)
npm run dev:web               # pantallas en http://localhost:5180
```

Usuarios de demostración (todos ficticios; la contraseña es `SEMILLA_CLAVE` del `.env`):

| Usuario | Roles | Empresas |
|---|---|---|
| javier.huaraca@estudioabc.test | Contador y Administrador | Todas. En su primer ingreso activa el código de verificación |
| lucia.paredes@estudioabc.test | Practicante | Titular de COMERCIAL ANDINA DEMO y SERVICIOS GENERALES NORTE DEMO |
| martin.salazar@estudioabc.test | Practicante | Titular de INVERSIONES DEL SUR DEMO |

Las empresas usan los RUC de prueba 20999000011, 20999000020 y 20999000038.

## Pruebas

```bash
npm run verificar             # compila todo y ejecuta las pruebas
```

Las pruebas de la API usan la base `rer_sire_test`, que se vacía y se migra en cada ejecución.

| Archivo | Casos del Plan QA (A08) y del A09 §9 |
|---|---|
| `apps/api/test/a09-autenticacion.test.ts` | CP-01, CP-03, CP-04, CP-06, CP-26; F-01 a F-10; refresco reutilizado; usuario desactivado; inactividad |
| `apps/api/test/a09-permisos-y-aislamiento.test.ts` | CP-02, CP-05, CP-27, CP-31; una prueba negativa por permiso y rol que no lo tiene |
| `apps/api/test/a10-cartera-y-periodos.test.ts` | RF-02, RF-03, RF-16, RF-19, RF-20, RF-21, RS-02 |
| `packages/compartido/src/compartido.test.ts` | RUC, matriz de permisos, reglas de contraseña, periodos |

## Estructura

```
db/
  init/          roles rer_migracion y rer_app, bases rer_sire y rer_sire_test
  migraciones/   SQL en orden: identidad, bitácora y RLS, cartera y periodos, cronograma SUNAT 2026, cola
  scripts/       migrar, reiniciar y semilla
packages/compartido/  matriz de permisos, validación de RUC, estados del periodo, esquemas de entrada
apps/api/        NestJS: identidad (A09), cartera y periodos (A10), bitácora
apps/worker/     pg-boss: apertura automática del mes (RF-21)
apps/web/        React + Vite: ingreso, empresas, ficha de empresa, usuarios, bitácora, mi cuenta
```

## Seguridad aplicada (A05 §8 y A09)

- Cada petición pasa, en orden, por autenticación, rol, acceso al cliente y contexto de base de datos
  (`AccesoGuard`); el cuerpo se valida con Zod. Una acción no permitida responde 403 y queda en la bitácora.
- Aislamiento en tres capas: la API verifica la empresa de la ruta, PostgreSQL filtra con RLS
  (`ENABLE` y `FORCE`) y la aplicación se conecta con `rer_app`, que no tiene `BYPASSRLS`.
- Contraseñas con Argon2id; bloqueo de 15 minutos tras 5 intentos; código de verificación (TOTP)
  obligatorio para Contador y Administrador.
- Token de acceso de 15 minutos solo en memoria; token de refresco rotativo en cookie httpOnly,
  SameSite=Strict. Si se reutiliza un token de refresco, se cierran todas las sesiones del usuario.
- Credenciales SIRE con cifrado de sobre (AES-256-GCM). La aplicación no tiene permiso para leer
  las columnas cifradas; registrarlas exige el código de verificación.
- La bitácora es de solo inserción: `rer_app` no tiene `UPDATE` ni `DELETE` sobre ella.

## Decisiones de construcción

- El día 1 se abre el mes que acaba de cerrar (el 1/11 se abre octubre, que se declara en noviembre).
  Si el worker estuvo apagado ese día, abre el mes al arrancar.
- El vencimiento sale del cronograma SUNAT 2026 por último dígito del RUC (`db/migraciones/004`).
  Para 2027 hay que agregar una migración con el cronograma nuevo.
- El titular debe tener el rol Practicante; el apoyo temporal puede ser otro practicante o el contador.
  Hay un solo titular y un solo apoyo vigentes por empresa.
- pg-boss necesita el permiso `CREATE` sobre la base para arrancar (`db/migraciones/005`).
