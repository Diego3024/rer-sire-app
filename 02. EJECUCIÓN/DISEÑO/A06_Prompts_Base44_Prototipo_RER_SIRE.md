# A06 · Prototipo UX/UI en Base44: un prompt de diseño + uno de corrección

**Plan de uso de los 5 mensajes diarios**
- **Mensaje 1:** el prompt de diseño completo de abajo. Pide solo diseño y navegación, con datos fijos y sin lógica real.
- **Mensaje 2:** la plantilla de corrección. Revisa todo con la lista de control antes de usarlo y junta **todos** los errores en ese único mensaje.
- **Mensajes 3 a 5:** quedan de reserva.

---

## Mensaje 1 · Prompt de diseño (copiar todo el bloque)

```
Crea un PROTOTIPO DE DISEÑO de alta fidelidad, navegable, llamado "RER Control · Estudio Contable ABC", en español de Perú.
OBJETIVO: mostrar cómo se verá y cómo se navegará la plataforma, no programar su lógica. Usa DATOS FIJOS DE EJEMPLO escritos en el diseño (los que doy abajo, sin calcular nada). Los botones solo navegan, abren un modal o muestran un aviso. No conectes ningún servicio externo. Prioriza que todas las pantallas existan, se vean consistentes y profesionales y se pueda navegar entre ellas.

CONTEXTO EN UNA LÍNEA: software interno de un estudio contable donde practicantes y un contador preparan, por cliente y por mes, las compras, las ventas y el cálculo del IGV y la Renta de empresas del Régimen Especial de Renta (RER), con datos del SIRE de SUNAT, y comparan con SUNAT antes de declarar manualmente.

══════════ 1. SISTEMA DE DISEÑO (aplicar igual en TODAS las pantallas) ══════════
Estilo: SaaS B2B sobrio y moderno, tipo panel administrativo. Desktop-first (1440 px de referencia). Nada de estética de landing page, gradientes llamativos ni ilustraciones grandes.

COLORES
- Primario #1F3864 (barra lateral, botón primario, enlaces activos). Hover del primario #2E5597. Primario suave #E8EEF8 (fondos de selección).
- Fondo de la aplicación #F5F7FA. Superficies y tarjetas #FFFFFF. Bordes #E2E8F0. Texto principal #0F172A, secundario #475569, deshabilitado #94A3B8.
- Éxito #15803D sobre #DCFCE7 · Aviso #B45309 sobre #FEF3C7 · Error #B91C1C sobre #FEE2E2 · Información #1D4ED8 sobre #DBEAFE · Neutro #475569 sobre #F1F5F9.

TIPOGRAFÍA
- Inter (o similar sans-serif). Título de página 24 px semibold; título de sección 18 px semibold; texto 14 px; texto de tabla 13 px; etiquetas y ayudas 12 px.
- Números con cifras tabulares y alineados a la derecha. RUC, serie-número y códigos en fuente monoespaciada 13 px.
- Formatos: importes "S/ 12,345.67", fechas "18/08/2026", periodo "Agosto 2026".

ESPACIADO Y FORMA
- Escala de 4/8 px. Padding de tarjetas 24 px. Separación entre secciones 24 px. Radio de borde 8 px (tarjetas 12 px). Sombra suave solo en tarjetas, modales y menús.
- Iconos de línea (estilo Lucide) de 18 px, siempre acompañados de texto o tooltip.

LAYOUT GENERAL
- Barra lateral fija a la izquierda de 248 px, color #1F3864, con el logo de texto "RER Control" y los ítems Panel del mes, Clientes, Reglas, Usuarios y Auditoría, cada uno con icono. Ítem activo con fondo #2E5597 y barra blanca de 3 px a la izquierda. Abajo: "Estudio Contable ABC" y la versión "Prototipo v0.1".
- Barra superior de 64 px, blanca, con borde inferior: buscador global "Buscar cliente por RUC o razón social (Ctrl+K)", selector de periodo "Agosto 2026 ▾", campana de alertas con un indicador rojo de 3, el "Selector de rol (demo)" con un menú de tres opciones (Practicante – Ana Torres, Contador – Javier Huaraca, Administrador – Admin Sistema) y el avatar con el nombre.
- Contenido con ancho máximo de 1440 px y un encabezado de página: migas de pan pequeñas, el título, un subtítulo gris y, a la derecha, las acciones (como máximo un botón primario por pantalla).
- Pie de página en gris claro: "Prototipo · datos ficticios · no conectado a SUNAT".

COMPONENTES
- Botones: Primario (relleno #1F3864, texto blanco), Secundario (blanco con borde #CBD5E1), Terciario (solo texto azul) y Peligro (relleno #B91C1C). Altura 36 px y radio 8 px. Deshabilitado al 50 %, con un tooltip que explica el motivo ("Solo el Contador puede validar el periodo").
- Chips de estado del periodo (siempre los mismos colores):
  Pendiente (neutro) · Procesado con observaciones (aviso) · En revisión humana (información) · Validado/Aceptado (éxito) · Declarado (verde oscuro #14532D sobre #BBF7D0, con icono de check).
- Chips de comprobante: Aceptado (éxito), Observado (aviso), Excluido (neutro, con texto tachado en la fila) y Excepción crítica (error).
- Chips de severidad: Crítica (error), Alta (aviso), Media (información).
- Tarjeta KPI: etiqueta 12 px gris, número 28 px semibold, una línea de contexto pequeña y un icono en círculo de color suave.
- Tabla densa: encabezado fijo #F8FAFC con texto 12 px en mayúsculas y gris, filas de 40 px, filas alternas, hover #F1F5F9, casillas de selección, columnas numéricas a la derecha, fila de totales al pie en negrita con fondo #F8FAFC, paginación "Mostrando 1–8 de 38" y filtros arriba (chips y búsqueda).
- Campo bloqueado: valor en gris con un icono de candado y el tooltip "Dato de SUNAT: no editable. Usa 'Registrar ajuste'".
- Campos de formulario: etiqueta arriba, altura 36 px, borde #CBD5E1, foco con anillo #2E5597 y mensaje de ayuda o error debajo.
- Stepper horizontal de 6 pasos: completado (círculo verde con check), actual (círculo azul relleno), pendiente (círculo gris) y bloqueado (candado gris, con tooltip del motivo).
- Pestañas subrayadas, modales centrados de 560 px, panel lateral derecho (drawer) de 480 px para detalles, avisos toast abajo a la derecha, banners de alerta a todo el ancho con icono y acción, y estados vacíos con icono, título, texto y botón.
- Accesibilidad: contraste AA, foco visible y etiquetas en todos los campos.

══════════ 2. PANTALLAS Y CONTENIDO DE EJEMPLO ══════════

P1. INICIO DE SESIÓN (sin barra lateral)
Pantalla dividida: a la izquierda, un panel #1F3864 con "RER Control", la frase "Compras, ventas y declaración mensual RER, por excepciones" y tres viñetas blancas (Importa desde SIRE o por archivo · Revisa solo lo que importa · Compara con SUNAT antes de declarar). A la derecha, una tarjeta blanca con Correo, Contraseña (con icono para mostrarla), "¿Olvidaste tu contraseña?" y el botón "Ingresar".
Variante P1-b, segundo factor (para Contador y Administrador): seis casillas para el código, el texto "Ingresa el código de tu aplicación de autenticación" y el botón "Verificar".
Variante P1-c: un banner rojo "Cuenta bloqueada por 15 minutos tras 5 intentos fallidos".

P2. PANEL DEL MES (pantalla de inicio)
Título "Panel del mes · Agosto 2026"; subtítulo "Cartera de clientes RER y avance de la declaración mensual".
Fila de 6 tarjetas KPI: Clientes 6 · Pendientes 1 · Con observaciones 2 · En revisión 1 · Validados 1 · Declarados 1.
Banner de aviso: "3 alertas críticas: 2 proveedores No Habidos en Ferretería El Progreso y 1 nota de crédito sin comprobante de origen en Transportes Ruta Sur".
Tabla "Cartera" (columnas: RUC | Razón social | Practicante | Estado | Cargados / Observados | IGV estimado | Renta estimada | Vence | Alertas):
20999000011 | Bodega San Martín Demo SAC | Ana Torres | En revisión humana | 76 / 4 | S/ 2,943.00 | S/ 918.00 | 17/09/2026 (en rojo: "en 2 días") | —
20999000022 | Ferretería El Progreso Demo EIRL | Ana Torres | Procesado con observaciones | 112 / 9 | S/ 4,120.50 | S/ 1,365.00 | 18/09/2026 | 2 críticas
20999000033 | Distribuidora Andina Demo SAC | Luis Ramos | Procesado con observaciones | 612 / 27 | S/ 18,402.30 | S/ 6,210.75 | 19/09/2026 | —
20999000044 | Transportes Ruta Sur Demo SRL | Luis Ramos | Pendiente | 0 / 0 | — | — | 22/09/2026 | 1 crítica
10999000055 | Panadería La Espiga Demo EIRL | Carla Díaz | Validado/Aceptado | 58 / 0 | S/ 1,086.00 | S/ 402.00 | 23/09/2026 | —
20999000066 | Servicios Gráficos Lima Demo SAC | Carla Díaz | Declarado | 64 / 0 | S/ 1,530.00 | S/ 540.00 | 24/09/2026 | —
Al hacer clic en una fila se va a P4 (el espacio de trabajo de ese cliente). Arriba de la tabla: filtros por estado y por practicante, y la búsqueda.

P3. CLIENTES RER
P3-a, lista: tabla con RUC, razón social, régimen (chip "RER"), practicante asignado, estado de las credenciales SIRE (chip "Configuradas" en verde o "No configuradas" en gris) y último periodo. Botón primario "Nuevo cliente" (solo para el Contador).
P3-b, ficha del cliente "Bodega San Martín Demo SAC": tarjeta de datos (RUC 20999000011, domicilio "Av. Los Olivos 123, San Martín de Porres, Lima", régimen RER y practicante Ana Torres).
Tarjeta "Credenciales SIRE" con icono de escudo:
- "Configuradas el 12/10/2026 por Javier Huaraca · último uso 18/09/2026 09:14".
- El texto de ayuda "Por seguridad, las credenciales nunca se muestran. Solo puedes reemplazarlas".
- El botón "Reemplazar credenciales", que abre un modal con client_id, client_secret, usuario SOL y clave SOL, todos tipo contraseña, y la casilla de selección "Confirmo que el cliente autorizó este acceso".
Tabla de historial de periodos: Julio 2026 Declarado · Agosto 2026 En revisión humana · Setiembre 2026 Pendiente.

P4. ESPACIO DE TRABAJO DEL CLIENTE-PERIODO (pantalla principal del practicante)
Encabezado fijo (sticky) en una tarjeta: "Bodega San Martín Demo SAC", RUC 20999000011 en monoespaciada, el chip del periodo "Agosto 2026", el chip de estado "En revisión humana", "Practicante: Ana Torres" y el enlace "Ver trazabilidad".
Debajo, el stepper: 1 Obtener datos ✓ · 2 Excepciones ✓ · 3 Compras ✓ · 4 Ventas ✓ · 5 Cálculo y comparación ✓ · 6 Validación (actual). Cada paso es clicable y muestra su contenido debajo:

P4.1 OBTENER DATOS. Dos tarjetas lado a lado:
- "Descargar desde SIRE (API)": indicador de estado con punto verde "SIRE disponible · verificado hace 2 min", el texto "Descarga las propuestas de Compras (RCE) y Ventas (RVIE) del periodo" y el botón primario "Descargar propuestas". Un interruptor pequeño "Simular SIRE caído (demo)".
- "Importar archivo .txt / .csv": una zona de arrastre punteada "Arrastra el archivo o haz clic para elegirlo", un selector "Registro: Compras (RCE) / Ventas (RVIE)" y la ayuda "El RUC y el periodo del archivo deben coincidir con este cliente".
Variante con SIRE caído: punto rojo "SIRE no responde · 3 intentos fallidos", el botón de descarga deshabilitado, un banner de aviso "SIRE no está disponible. Puedes continuar importando el archivo descargado del portal SUNAT; el resultado será el mismo" y la tarjeta de archivo resaltada con borde azul.
Tabla "Historial de lotes" (columnas: Fecha y hora | Usuario | Origen | Registro | Archivo | Huella | Leídas | Rechazadas | Estado):
18/09/2026 09:14 | Ana Torres | API | RCE | — | a91f03c2 | 38 | 0 | Completado
18/09/2026 09:15 | Ana Torres | API | RVIE | — | 5be7d410 | 38 | 0 | Completado
17/09/2026 16:40 | Ana Torres | ARCHIVO | RCE | LE2099900001120260800080400021112.txt | 77c2e9a1 | 38 | 2 | Reemplazado
El chip de origen API es azul y el de ARCHIVO, morado.

P4.2 EXCEPCIONES. Arriba, chips con conteo: Abiertas 0 · Propuestas 1 · Aprobadas 3 · Rechazadas 0, y filtros por severidad, regla y estado. Tabla (columnas: Severidad | Comprobante | Regla | Motivo | Propuesta | Estado | Acciones):
Crítica | 01 F001-004512 · 20999123451 | C-03 v1.0 | Proveedor con condición No Habido en SUNAT | Excluir del registro | Aprobada | Ver
Alta | 01 E001-000231 · 20999123452 | C-06 v1.0 | El tipo de cambio no coincide con SUNAT del 05/08/2026 (3.752 vs 3.761) | Usar el TC de SUNAT | Aprobada | Ver
Media | 01 F002-000087 · 20999123453 | C-07 v1.0 | Compra 3.4 veces mayor al promedio del cliente | Mantener (compra de equipo) | Aprobada | Ver
Media | 03 B001-001290 · 10999123454 | C-02 v1.0 | Posible gasto personal (restaurante) | Excluir | Propuesta | Aprobar / Rechazar (solo Contador)
Al hacer clic en una fila se abre un drawer con el detalle del comprobante, la regla y su descripción, el historial de la propuesta (quién y cuándo) y un campo "Comentario (obligatorio)".

P4.3 COMPRAS. Barra superior: búsqueda, filtros (estado, regla, rango de fechas), el interruptor "Mostrar campos ocultos del SIRE" y el botón secundario "Exportar". Tabla (columnas: RUC proveedor | Razón social | Tipo | Serie-Número | Emisión | Base imponible | IGV | Total | Mon. | TC | Estado | Regla):
20999123451 | Comercial Norte Demo SAC | 01 | F001-004512 | 03/08/2026 | 1,250.00 | 225.00 | 1,475.00 | PEN | — | Excluido | C-03
20999123452 | Importaciones Pacífico Demo SAC | 01 | E001-000231 | 05/08/2026 | 3,000.00 | 540.00 | 3,540.00 | USD | 3.761 | Aceptado | C-06
20999123453 | Tecnología Integral Demo SAC | 01 | F002-000087 | 08/08/2026 | 8,400.00 | 1,512.00 | 9,912.00 | PEN | — | Aceptado | C-07
20999123455 | Distribuidora Lima Demo SAC | 01 | F003-010254 | 10/08/2026 | 5,620.00 | 1,011.60 | 6,631.60 | PEN | — | Aceptado | —
20999123456 | Abarrotes Mayoristas Demo SAC | 01 | F001-022871 | 12/08/2026 | 4,180.00 | 752.40 | 4,932.40 | PEN | — | Aceptado | —
20999123457 | Envases del Sur Demo EIRL | 01 | F004-000912 | 15/08/2026 | 2,310.00 | 415.80 | 2,725.80 | PEN | — | Aceptado | —
20999123458 | Servicios Logísticos Demo SAC | 01 | F001-003377 | 20/08/2026 | 1,890.00 | 340.20 | 2,230.20 | PEN | — | Observado | C-04
10999123454 | Restaurante El Sabor Demo | 03 | B001-001290 | 22/08/2026 | 160.00 | 28.80 | 188.80 | PEN | — | Excluido | C-02
Las columnas Base imponible, IGV y Total llevan el icono de candado en el encabezado. Las filas excluidas se muestran tachadas y en gris.
Fila de totales al pie: "Total aceptado del periodo (38 comprobantes): Base S/ 42,350.00 · IGV S/ 7,623.00 · Total S/ 49,973.00". Paginación "Mostrando 1–8 de 38".
Al hacer clic en una fila se abre un drawer con todos los campos del SIRE, el origen (lote a91f03c2, API, 18/09/2026 09:14), las reglas aplicadas con su versión, los campos editables (Glosa, Centro de costo, Clasificación), el botón "Registrar ajuste" (solo Contador) y el historial de cambios con el valor anterior y el nuevo.

P4.4 VENTAS. El mismo diseño que Compras (columnas: RUC/DNI cliente | Cliente | Tipo | Serie-Número | Emisión | Base imponible | IGV | Total | Estado | Regla).
Debe incluir: una fila anulada y tachada "01 F001-000118 · Anulado (V-01)"; una fila de alerta a todo el ancho, en ámbar, "Salto de correlativo: faltan F001-000125 a F001-000127 (V-02)"; y una nota de crédito "07 FC01-000004", con un icono de enlace "Referencia: F001-000110".
Totales al pie: "Total aceptado del periodo (38 comprobantes): Base S/ 61,200.00 · IGV S/ 11,016.00 · Total S/ 72,216.00".

P4.5 CÁLCULO Y COMPARACIÓN CON SUNAT. Dos tarjetas arriba:
- "IGV del periodo": IGV de ventas S/ 11,016.00 − IGV de compras S/ 7,623.00 − Saldo a favor del periodo anterior S/ 450.00 = IGV resultante S/ 2,943.00 (con la cifra final grande).
- "Renta RER": Base imponible de ventas S/ 61,200.00 × 1.5 % = S/ 918.00.
Tabla "Comparación con SUNAT" (columnas: Casilla | Descripción | Calculado por el sistema | Valor en SUNAT (campo editable) | Diferencia | Resultado):
100 | Base imponible de ventas gravadas | 61,200.00 | 61,200.00 | 0.00 | ✓ Coincide (verde)
107 | Base imponible de compras gravadas | 42,350.00 | 42,350.00 | 0.00 | ✓ Coincide
145 | Saldo a favor del periodo anterior | 450.00 | 450.00 | 0.00 | ✓ Coincide
184 | IGV: tributo a pagar o saldo a favor (C140 − C145) | 2,943.00 | 2,944.00 | 1.00 | ⚠ Diferencia menor (ámbar)
Nota bajo la tabla: "Una diferencia de IGV mayor a S/ 1.00, un RUC distinto o una venta de SUNAT que no está aquí es una discrepancia crítica y bloquea la validación". Botón primario "Registrar comparación".
Variante: la misma tabla con la casilla 184 en rojo "✕ Discrepancia crítica (S/ 12.40)" y el banner rojo "No se puede validar el periodo hasta resolver la discrepancia".

P4.6 VALIDACIÓN. Una tarjeta de resumen (cargados 76, observados 4, excepciones abiertas 0, IGV S/ 2,943.00, Renta S/ 918.00). Una lista de verificación con checks verdes: Datos obtenidos · Excepciones cerradas · Compras revisadas · Ventas revisadas · Comparación registrada sin discrepancias críticas.
Las acciones cambian según el rol del selector:
- Practicante: "Enviar a revisión del contador" (primario).
- Contador: "Validar periodo" (primario), "Devolver con observaciones" (secundario; abre un modal con el motivo obligatorio), "Marcar como declarado" (abre un modal con la casilla "Confirmo que presenté la declaración en el Formulario Virtual 621 de SUNAT" y el campo opcional "Número de orden") y "Exportar Excel / PDF".
- Administrador: solo lectura, con el banner "Tu rol no participa en la validación".

P5. TRAZABILIDAD DEL CLIENTE-PERIODO. Una línea de tiempo vertical con iconos y colores por tipo de evento, cada uno con fecha y hora, usuario y descripción:
18/09 09:14 Ana Torres · Descargó RCE desde SIRE (38 comprobantes, lote a91f03c2)
18/09 09:20 Sistema · Aplicó las reglas v1.0: 4 observaciones
18/09 10:02 Ana Torres · Propuso "Excluir" en la compra B001-001290 (C-02)
18/09 11:30 Javier Huaraca · Aprobó la excepción C-03 en F001-004512
18/09 11:41 Ana Torres · Editó la glosa de F003-010254: "Mercadería" → "Mercadería abarrotes agosto"
18/09 12:05 Ana Torres · Registró la comparación con SUNAT (casilla 184: diferencia S/ 1.00)
18/09 12:06 Ana Torres · Cambió el estado: Procesado con observaciones → En revisión humana
Tiene filtros por tipo de evento y por usuario, y el botón "Exportar".

P6. REGLAS (Administrador y Contador). Tabla (columnas: Código | Nombre | Registro | Acción | Versión | Vigencia | Estado):
C-01 Duplicado · C-02 Posible gasto personal · C-03 Condición del proveedor · C-04 Redondeo de IGV · C-05 Fecha fuera de periodo · C-06 Tipo de cambio · C-07 Monto inusual · V-01 Anulado · V-02 Salto de correlativo · V-03 Inconsistencia de IGV · V-04 Nota de crédito sin origen o mayor al original.
Todas en la versión v1.0, vigentes desde el 01/07/2026 y en estado "Activa". Una fila extra "C-04 Redondeo de IGV v1.1 · Borrador (umbral S/ 0.10 → S/ 0.05)", con los botones "Aprobar y activar" (solo Contador) y "Editar" (solo Administrador).
Un drawer de detalle de la regla muestra la descripción, los parámetros y el historial de versiones.

P7. USUARIOS (solo Administrador). Tabla (columnas: Nombre | Correo | Rol | 2FA | Clientes asignados | Estado | Acciones):
Ana Torres · Practicante · 2FA opcional (no) · 2 clientes · Activo
Luis Ramos · Practicante · no · 2 · Activo
Carla Díaz · Practicante · no · 2 · Activo
Javier Huaraca · Contador · sí · Todos · Activo
Admin Sistema · Administrador · sí · — · Activo
Botón "Nuevo usuario", que abre un modal con nombre, correo, rol, contraseña temporal y la asignación de clientes con casillas de selección.

P8. AUDITORÍA (Administrador y Contador). Bitácora global de solo lectura, con filtros por usuario, tipo, cliente y fechas (columnas: Fecha y hora | Usuario | Evento | Cliente | Detalle | IP):
18/09 08:55 Ana Torres · Ingreso correcto
18/09 08:52 desconocido · Ingreso fallido (3/5) · luis.ramos@…
18/09 11:31 Luis Ramos · Acción denegada · "Validar periodo" (403)
18/09 09:14 Sistema · Uso de credencial SIRE · Bodega San Martín
17/09 18:20 Admin Sistema · Cambio de rol · Carla Díaz: Practicante
Los eventos de seguridad llevan un icono de escudo y color de aviso.

══════════ 3. COMPORTAMIENTO DEL SELECTOR DE ROL (demo visual) ══════════
- Practicante: la barra lateral muestra solo Panel del mes y Clientes. En el Panel y en Clientes ve solo los 2 clientes de Ana Torres. Los botones de Contador aparecen deshabilitados con su tooltip.
- Contador: ve todo menos Usuarios.
- Administrador: ve Panel (solo lectura), Clientes (solo lectura), Reglas, Usuarios y Auditoría. No ve los botones de validación.

══════════ 4. ESTADOS ESPECIALES QUE DEBEN EXISTIR ══════════
- Estado vacío en Compras de Setiembre 2026: icono de documento, "Aún no hay comprobantes para Setiembre 2026" y "Descárgalos desde SIRE o importa el archivo", con el botón "Ir a Obtener datos".
- Carga: filas esqueleto grises en las tablas.
- Aviso de éxito: "Se importaron 38 comprobantes; 4 requieren revisión".
- Modal de confirmación para Marcar como declarado, Reabrir y Devolver.
- Pantalla "No tienes acceso a este cliente" (icono de candado y botón "Volver al panel").

══════════ 5. RESPONSIVE ══════════
- Desktop de 1366 a 1920 px como diseño principal.
- En tablet (768–1024 px), la barra lateral se colapsa a iconos; el Panel del mes y la Validación se ven en una columna; las tablas tienen scroll horizontal con la primera columna fija.

══════════ 6. MICROCOPY ══════════
- Usa vocabulario contable: comprobante, periodo, RUC, serie-número, base imponible, IGV, Renta, SIRE, RCE, RVIE, casilla, declarar.
- Nunca uses palabras técnicas como "registro creado", "tenant", "entidad", "error 500" o "null".
- Los botones llevan verbos claros: "Descargar propuestas", "Importar archivo", "Registrar comparación", "Enviar a revisión", "Validar periodo".

NO HAGAS: lógica real de cálculo, conexión con SUNAT, envío de correos ni registro público de usuarios. Solo el diseño navegable con los datos de ejemplo de este prompt.
```

---

## Lista de control antes de escribir el mensaje 2

Revisa todo esto con el prototipo abierto y anota en una sola lista lo que falle:

**Sistema de diseño**
- [ ] Colores primario, fondo, chips y botones como en la sección 1.
- [ ] La misma tipografía en todo; números alineados a la derecha; RUC y serie en monoespaciada.
- [ ] Formatos S/ 12,345.67, dd/mm/aaaa y «Agosto 2026».
- [ ] Barra lateral de 248 px, barra superior de 64 px, pie «Prototipo · datos ficticios».

**Pantallas** (¿existen y se puede llegar a ellas?)
- [ ] P1 inicio de sesión y sus variantes: 2FA y cuenta bloqueada.
- [ ] P2 panel con 6 tarjetas KPI, banner y tabla de 6 clientes.
- [ ] P3 lista y ficha del cliente; credenciales nunca visibles.
- [ ] P4 encabezado fijo y stepper de 6 pasos, cada uno con su contenido (4.1 a 4.6).
- [ ] P4.1 variante con SIRE caído.
- [ ] P4.5 variante con discrepancia crítica.
- [ ] P5 trazabilidad, P6 reglas, P7 usuarios y P8 auditoría.

**Roles**
- [ ] El selector cambia la barra lateral y los botones según la sección 3.

**Estados especiales**
- [ ] Vacío, carga, aviso de éxito, modales y «No tienes acceso».

**Datos**
- [ ] Los importes y textos coinciden con el prompt; no aparecen datos inventados en inglés ni «Lorem ipsum».

## Mensaje 2 · Plantilla de corrección (un solo mensaje con todo)

```
Corrige SOLO lo siguiente en el prototipo "RER Control" y no cambies nada más del diseño, de los datos ni de la navegación:

SISTEMA DE DISEÑO
1. [Pantalla o componente] — Ahora: [lo que se ve]. Debe: [lo que pide el diseño].

PANTALLAS QUE FALTAN O ESTÁN INCOMPLETAS
2. [P4.5 Cálculo] — Falta [la variante de discrepancia crítica con el banner rojo]. Debe verse como: [copiar el texto del prompt original].

NAVEGACIÓN
3. [Desde dónde] — Al hacer clic en [elemento] debe ir a [pantalla].

ROLES
4. [Rol] — Ahora ve [X]. Debe ver [Y].

DATOS Y TEXTOS
5. [Pantalla] — Cambia "[texto actual]" por "[texto correcto]".

Mantén el sistema de diseño: primario #1F3864, fondo #F5F7FA, Inter, tablas densas, chips de estado y pie "Prototipo · datos ficticios · no conectado a SUNAT".
```

**Consejo:** escribe cada error con «Ahora / Debe» y, cuando sea un texto o una tabla, copia la parte exacta del prompt original. Base44 corrige mejor así que con descripciones generales.

---

## Evidencia del A06 (criterio: «prototipo revisado con observaciones cerradas»)

1. Haz capturas de P1 a P8, de sus variantes y de los tres roles.
2. Muestra el prototipo al contador y a uno o dos practicantes, y registra lo que digan en el acta:

| N° | Pantalla | Observación | Quién | Prioridad | Estado | Cómo se cerró |
|---|---|---|---|---|---|---|
| 1 | | | | Alta / Media / Baja | Abierta / Cerrada | |

3. Requisitos de la EDT y pantalla del prototipo que los cubre:

| Requisito | Pantalla |
|---|---|
| RF-02, RF-03 | P2, P3 y el encabezado de P4 |
| RF-10 | P4.2 Excepciones |
| RF-17 | P2 Panel del mes |

**Casilla 184** (guía de SUNAT del Formulario 621): IGV tributo a pagar o saldo a favor = casilla 140 − casilla 145.

---

## Mensaje 2 preparado tras revisar el prototipo publicado (20/10/2026)

Revisé https://rer-control-pro.base44.app con los roles Contador y Administrador. El diseño cumple el prompt. Este mensaje corrige lo observado y agrega la administración de usuarios y empresas. Asume la opción recomendada: **el contador es también el administrador del estudio**.

```
Corrige y amplía SOLO lo siguiente en el prototipo "RER Control"; no cambies nada más del diseño, de los datos ni de la navegación:

CORRECCIONES
1. Ficha del cliente, tarjeta Credenciales SIRE — Ahora: "Configuradas el 12/10/2026 … último uso 18/09/2026" (la fecha de uso es anterior a la de registro). Debe: "Configuradas el 02/09/2026 por Javier Huaraca · último uso 18/09/2026 09:14".
2. Stepper del Espacio de trabajo — Ahora: al hacer clic en un paso, los pasos siguientes pasan a "Pendiente". Debe: el clic solo resalta el paso que se está viendo; el estado de cada paso (completado, actual, pendiente) no cambia. Para Bodega San Martín, Agosto 2026, los pasos 1 a 5 siguen completados y el 6 es el actual.
3. Tablas — Ahora: los importes ("S/ 2,943.00" en el Panel), las series ("F001-004512") y las razones sociales se parten en dos líneas. Debe: importes, RUC y serie-número sin salto de línea (nowrap); la razón social puede usar 2 líneas como máximo, con puntos suspensivos y un tooltip.

ROLES (reemplazar el selector de rol)
4. El selector de rol tiene dos opciones: "Contador y administrador – Javier Huaraca" y "Practicante – Ana Torres". El contador y administrador ve todas las pantallas (incluida Usuarios) y todas las acciones. El practicante ve solo Panel del mes y Clientes, y solo sus empresas asignadas.
5. En Usuarios, la columna Rol muestra "Contador · Administrador" para Javier Huaraca. Borra la fila "Admin Sistema".

ADMINISTRACIÓN DE EMPRESAS (solo el contador y administrador)
6. En Clientes RER, agrega la columna "Estado" con los chips "Activo" (éxito) y "De baja" (neutro), y un filtro "Activos / De baja / Todos" (por defecto, Activos). Agrega una fila de ejemplo dada de baja: 20999000077 | Librería Central Demo SAC | De baja desde 31/07/2026 | sin practicante.
7. En la ficha del cliente, agrega un menú "Acciones" con:
   a) "Editar datos".
   b) "Asignar practicante": un modal con un selector de practicante responsable y la nota "El practicante solo verá esta empresa en su panel".
   c) "Dar de baja": un modal de advertencia con el título "Dar de baja a Bodega San Martín Demo SAC". Su texto dice: "La empresa dejará de aparecer en el panel y en las búsquedas, se quitará la asignación del practicante y se borrarán sus credenciales SIRE. Su historial de periodos, comprobantes y trazabilidad se conserva solo para consulta, porque debe poder reconstruirse ante una fiscalización." Tiene un campo de motivo obligatorio (Dejó de ser cliente / Cambió de régimen / Otro) y una fecha de baja, con los botones "Cancelar" y "Dar de baja" (peligro).
   d) En una empresa dada de baja: un banner gris "Empresa dada de baja el 31/07/2026 · solo consulta", con el botón "Reactivar" y todas las demás acciones deshabilitadas.
   e) "Eliminar definitivamente": solo aparece en las empresas dadas de baja, está deshabilitado y tiene el tooltip "Disponible cuando venza el plazo de conservación (prescripción tributaria). Hasta entonces la información se conserva".
8. Botón "Nuevo cliente": un modal con RUC (con el botón "Consultar RUC", simulado), razón social, domicilio fiscal, régimen (fijo en RER) y practicante responsable.

ASIGNACIÓN DE CARTERA
9. En Usuarios, el botón "Asignar empresas" en cada practicante abre un panel lateral con la lista de empresas activas, casillas de selección y un buscador. Muestra las empresas que ya tienen otro practicante con la nota "Asignada a Luis Ramos" y, al marcarlas, avisa: "Se reasignará de Luis Ramos a Ana Torres".
10. En Usuarios, al desactivar a un practicante, el modal dice: "Ana Torres tiene 2 empresas asignadas. Reasígnalas antes de desactivar", con un selector de practicante de destino.
11. Cada alta, baja, reactivación, asignación y reasignación aparece en Auditoría con usuario, fecha, hora y motivo.

Mantén el sistema de diseño: primario #1F3864, fondo #F5F7FA, Inter, tablas densas, chips de estado y pie "Prototipo · datos ficticios · no conectado a SUNAT".
```
