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
| A11 Importación SIRE .txt/.csv | Construida y probada | `packages/compartido/src/sire.ts`, `apps/api/src/ingesta`, `db/migraciones/006` |
| A12 Integración API SIRE | Construida y probada con un SUNAT simulado; falta la prueba con las credenciales reales | `apps/worker/src/sire-cliente.ts`, `apps/worker/src/descarga.ts` |
| A13 Normalización y mapeo de datos RER | Construida y probada | `packages/compartido/src/sire.ts`, `db/migraciones/007`, ficha del comprobante en la web |
| A14 Reglas versionadas y gestión de excepciones | Construida y probada | `apps/api/src/revision`, `db/migraciones/008`, páginas de comprobantes y reglas en la web |
| A15 Módulo de compras RER | Construida y probada | Exportación a Excel de compras contabilizadas, excluidas o todas (`apps/api/src/liquidacion`, `apps/api/src/comun/xlsx.ts`) |
| A16 Módulo de ventas RER | Construida y probada | Exportación de ventas y notas de crédito con el comprobante que modifican en la lista |
| A17 Cálculo de declaración mensual | Construida y probada | Liquidación del FV 621 y contraste con SUNAT (`packages/compartido/src/liquidacion.ts`, `db/migraciones/011`, página de liquidación) |
| A18 en adelante | Pendiente | — |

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
npm run dev:worker            # tareas en segundo plano: apertura del mes el día 1 y descargas de SIRE
npm run dev:web               # pantallas en http://localhost:5180
```

Si la base ya existía antes de la versión 0.3, crea una vez el rol del worker:

```bash
docker exec rer-sire-pg psql -U postgres -c "CREATE ROLE rer_worker LOGIN PASSWORD 'rer_worker_dev' IN ROLE rer_app;" -c "GRANT CONNECT ON DATABASE rer_sire, rer_sire_test TO rer_worker;"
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

Las pruebas de la API usan la base `rer_sire_test`, que se vacía y se migra en cada ejecución. Los datos de
`apps/api/test/datos` son las propuestas SIRE de setiembre 2026 anonimizadas y el caso de alto volumen.

| Archivo | Casos del Plan QA (A08) y del A09 §9 |
|---|---|
| `apps/api/test/a09-autenticacion.test.ts` | CP-01, CP-03, CP-04, CP-06, CP-26; F-01 a F-10; refresco reutilizado; usuario desactivado; inactividad |
| `apps/api/test/a09-permisos-y-aislamiento.test.ts` | CP-02, CP-05, CP-27, CP-31; una prueba negativa por permiso y rol que no lo tiene |
| `apps/api/test/a10-cartera-y-periodos.test.ts` | RF-02, RF-03, RF-16, RF-19, RF-20, RF-21, RS-02 |
| `apps/api/test/a11-importacion-sire.test.ts` | F05-04 a F05-09, F06-01 a F06-03, F10-01, F16-02 (1 050 comprobantes) y el lado de la API de la descarga |
| `apps/api/test/a13-normalizacion.test.ts` | F10-01 a F10-03; desglose por destino; notas de crédito enlazadas y en negativo; descuentos; IGV 10 %; RUC no válido |
| `apps/api/test/a14-reglas-y-revision.test.ts` | F07-01 a F07-05, F08-01 a F08-07, F09-01 y F09-02; versiones de reglas con aprobación; proveedores observados |
| `apps/api/test/datos-y-padron.test.ts` | Límites de texto en empresas, usuarios y motivos; consulta de RUC y DNI simulada |
| `apps/api/test/a15-a17-listas-y-liquidacion.test.ts` | RF-25 y RNF-03 caso 3 (exportación), notas de crédito enlazadas en ventas, RF-13 casos 1 a 4, RC-01 y R19 (aviso al enviar con compras por revisar) |
| `apps/worker/src/descarga.test.ts` | F05-01 y F05-03 contra un SUNAT simulado; credenciales rechazadas; solo servidores de SUNAT; cortocircuito |
| `packages/compartido/src/compartido.test.ts` | RUC, matriz de permisos, reglas de contraseña, periodos y lector de archivos SIRE |

## Estructura

```
db/
  init/          roles rer_migracion y rer_app, bases rer_sire y rer_sire_test
  migraciones/   SQL en orden: identidad, bitácora y RLS, cartera y periodos, cronograma SUNAT 2026, cola
  scripts/       migrar, reiniciar y semilla
packages/compartido/  matriz de permisos, validación de RUC, estados del periodo, esquemas de entrada
apps/api/        NestJS: identidad (A09), cartera y periodos (A10), bitácora
apps/worker/     pg-boss: apertura automática del mes (RF-21) y descarga de SIRE por API (A12)
apps/web/        React + Vite: ingreso, empresas, ficha de empresa, comprobantes, reglas, usuarios, bitácora, mi cuenta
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
- Una sola ruta de ingesta (ADR-04): el archivo subido y el que descarga el worker pasan por el mismo lector
  (`leerArchivoSire`) y el mismo resumen previo. Nada cambia hasta que la persona pulsa «Aplicar».
- Sincronización por CAR: los que siguen conservan su estado, los nuevos llegan «Por revisar» (compras) o
  «Contabilizada» (ventas) y los que ya no están pasan a «Excluido en SIRE». Si vuelven a aparecer, regresan.
- Los importes en otra moneda se guardan en soles con el tipo de cambio de SIRE; el original queda aparte.
  Los montos de SUNAT no se pueden modificar: lo impide un disparador de la base.
- Solo el worker lee las credenciales SIRE (rol `rer_worker`) y solo habla con servidores `*.sunat.gob.pe`.
  Tras 3 caídas de SUNAT en 10 minutos deja de intentar durante 5 y pide importar el archivo.
- Normalización RER (A13): los importes se guardan desglosados (compras por destino DG, DGNG y DNG; ventas en
  gravada neta de descuentos, exportación, exonerado e inafecto). Las notas de crédito quedan en negativo y se
  enlazan con el comprobante que modifican. Se marcan el IGV de 10 % y el RUC con dígito verificador inválido.
  La fila completa de SIRE está en la ficha.
- Compras y ventas se ven con la vista resumida de SISCONT: tipo de documento, documento y tercero fijos a la
  izquierda; RUC y razón social del contribuyente, fechas y el tramo tributario con Moneda (BI Gravado DG a Total CP
  en compras, BI Gravada a Total CP en ventas), que se muestra siempre aunque esté en cero. Los importes van como los
  trae SIRE y la fila de totales suma ese tramo en soles, sin los excluidos (`packages/compartido/src/vista-sire.ts`).
- Reglas (A14): 14 reglas que solo alertan (duplicado, proveedor observado, RUC inválido, nota de crédito mayor o sin
  origen, IGV descuadrado, moneda extranjera, monto inusual, sin crédito fiscal, fecha fuera del mes, importación,
  IGV 10 %, anulado y salto de correlativo). Cada cambio crea una versión con motivo; el administrador o el contador la
  proponen y el contador la aprueba. Cada alerta guarda la versión que la generó y se recalcula al cargar o con
  «Aplicar reglas».
- Revisión (A14): Por revisar, Contabilizada y Excluida (motivo obligatorio), una a una o en bloque, con «Deshacer».
  Eliminar borra el comprobante tras escribir ELIMINAR y deja una línea en la bitácora; vuelve como «Por revisar» si se
  trae otra vez de SIRE. Se decide mientras el mes está en preparación; en revisión, solo el contador.
- Listas en Excel (A15 y A16): se exporta lo que muestra el filtro (contabilizadas, excluidas o todas) con los importes en soles,
  el motivo de exclusión, el comprobante que modifica cada nota y una hoja de resumen. Queda en la bitácora.
- Liquidación del FV 621 (A17): se calcula siempre desde las compras y ventas contabilizadas, en soles enteros por casilla
  (101 y 108 = base × 18 %, 140 = 131 − 178, 184 = 140 − 145, 312 = 1.5 % de 301). Las notas de crédito de un mes anterior van a
  102 y 103. El saldo a favor anterior, las percepciones, retenciones, pagos e intereses los ingresa la persona. Las compras
  para ventas gravadas y no gravadas usan la prorrata de 12 meses de ventas; sin esa historia no dan crédito. Lo que muestra SUNAT
  se escribe por casilla: más de S/ 1 de diferencia es crítica y el contador no puede validar el mes (RC-01).
- Enviar a revisión con compras «Por revisar» pide confirmación y queda en la bitácora (riesgo R19): el motivo es obligatorio.
- Textos que escribe la persona (razón social, domicilio, nombre de usuario y motivos): espacios repetidos se unen, razón
  social hasta 150 caracteres, domicilio hasta 200 y nombre hasta 120. Se aceptan tildes, ñ y signos comunes (. , & - ' ( ) /),
  pero no textos hechos de símbolos, más de 3 símbolos seguidos, más símbolos que letras y números, ni < >
  (`revisarTexto` en `packages/compartido/src/esquemas.ts`). La pantalla avisa mientras se escribe.
- Consulta de RUC y DNI (`apps/api/src/comun/padron.ts`): con `DECOLECTA_TOKEN` (decolecta, el mismo servicio de SISCONT, plan
  gratuito) o con `APISPERU_TOKEN`. Trae la razón social y el domicilio del RUC, o el nombre del DNI. Sin token, los datos se escriben a mano.
- Experiencia de uso: migas de pan, avisos que confirman cada acción, ayuda contextual, estados vacíos con el paso
  siguiente, atajos de teclado (`/` busca, `Esc` cierra, `?` muestra los atajos), modo oscuro, menú plegable en celular
  y foco visible para usar el sistema con teclado.
