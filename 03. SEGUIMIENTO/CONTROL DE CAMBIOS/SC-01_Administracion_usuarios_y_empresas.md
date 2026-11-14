# Solicitud de cambio SC-01 · Administración de usuarios y de empresas clientes

> **Versión anterior (20/10/2026).** La vigente es `SC-01_Solicitud_de_cambio_v1.1.docx` (23/10/2026), que incluye titular y apoyo, credenciales y periodo automático.

| Campo | Valor |
|---|---|
| Proyecto | Automatización del proceso RER y SIRE |
| ID | SC-01 |
| Fecha de solicitud | 20/10/2026 |
| Solicitante | Diego Blas Quispetito Herrera, Jefe de Proyecto. La propuesta surgió en la revisión del prototipo (A06) |
| Tipo | Cambio de alcance (requisitos): modifica 3 requisitos validados y agrega 2 |
| Prioridad | Alta: afecta A07, A09 y A10, que empiezan el 21/10/2026 |
| Quién aprueba | Sponsor: Javier Huaraca Herrera. Según la tabla de autoridad del Charter, el «cambio de alcance, presupuesto o fecha de cierre» lo decide el Sponsor, con la evaluación del Jefe del Proyecto |
| Estado | **Pendiente de aprobación** |

## 1. Descripción del cambio

1. **El contador también es el administrador del estudio.** El sistema mantiene los tres roles (Practicante, Contador y Administrador), y una misma persona puede tener más de uno. En el estudio, Javier Huaraca tendrá los roles Contador y Administrador.
2. **Asignación de cartera.** El administrador asigna cada empresa cliente a un practicante responsable. El practicante solo ve y trabaja las empresas que tiene asignadas.
3. **Alta, baja y reactivación de empresas.** Solo el administrador crea empresas, las edita, las da de baja cuando el cliente se va y las reactiva. Dar de baja **no borra** la información:
   - la empresa sale del panel y de las búsquedas;
   - se quita la asignación del practicante;
   - se eliminan sus credenciales SIRE;
   - el historial queda solo para consulta.
   
   El borrado definitivo solo se permite cuando vence el plazo de conservación (prescripción tributaria, art. 43 del Código Tributario: en general 4 años).

## 2. Justificación

- Refleja cómo trabaja el estudio: el contador es el propietario y es quien reparte los clientes entre los 5 practicantes.
- Sin la asignación, cualquier practicante ve los 100 clientes. Eso contradice el mínimo privilegio (RS-01) y aumenta el riesgo de trabajar con el cliente equivocado (RNF-03, HU-02).
- Los requisitos actuales no dicen quién crea las empresas ni qué pasa cuando un cliente se va. Ese vacío generaría retrabajo en A10.
- Borrar una empresa rompería la trazabilidad exigida (RF-15, RNF-05 y CA-07: el 100 % de los casos reconstruibles).

## 3. Situación actual frente a la propuesta

| Tema | Hoy (línea base) | Propuesta |
|---|---|---|
| Roles | 3 roles separados (RF-01, HU-01) | Los mismos 3 roles; una persona puede tener varios |
| Administrador | Gestiona usuarios, reglas y auditoría; no se nombra a nadie | Lo mismo, más empresas y asignación de cartera; lo ejerce el contador |
| Asignación de practicantes | No especificada | RF-19 nuevo |
| Alta y baja de empresas | No especificada (RF-02 solo dice «gestionar cartera») | RF-20 nuevo, con baja lógica |
| Prueba de permisos | CA-08 por rol | CA-08 por rol y por cartera asignada; CA-11 y CA-12 nuevos |

## 4. Requisitos propuestos (texto para la línea base)

| ID | Tipo | Requisito | Criterio de aceptación | MoSCoW |
|---|---|---|---|---|
| RF-01 (modificado) | Funcional | El sistema permite acceso con los roles Practicante, Contador y Administrador; un usuario puede tener uno o varios roles. | Un usuario con los roles Contador y Administrador ejecuta las acciones de ambos; un Practicante solo las suyas. | Must |
| RF-19 (nuevo) | Funcional | El Administrador asigna cada empresa activa a un practicante responsable y puede reasignarla. | El practicante solo ve, busca y exporta las empresas asignadas; una reasignación queda en la auditoría con usuario, fecha, hora y motivo. | Must |
| RF-20 (nuevo) | Funcional | El Administrador crea, edita, da de baja y reactiva empresas; la baja conserva el historial y elimina las credenciales SIRE. | Una empresa dada de baja no aparece en el panel ni en las búsquedas, su historial se puede consultar y sus credenciales ya no existen; el borrado definitivo no está disponible antes del plazo de conservación. | Should |
| RS-01 (modificado) | Seguridad | Mínimo privilegio por rol **y por cartera asignada**. | Un practicante que pide los datos de una empresa no asignada recibe «No tienes acceso a este cliente» (también si manipula la URL). | Must |
| HU-19 (nueva) | Historia | Como Contador-administrador, quiero asignar empresas a los practicantes y dar de baja las que dejan de ser clientes, para repartir el trabajo y mantener la cartera al día sin perder la trazabilidad. | RF-19 y RF-20 | Must |
| CA-11 (nuevo) | Aceptación | Asignación de cartera | El practicante A no ve ninguna empresa del practicante B (prueba de QC). | — |
| CA-12 (nuevo) | Aceptación | Baja de empresa | Tras la baja, el historial se puede consultar y las credenciales SIRE ya no existen (prueba de QC). | — |

## 5. Análisis de impacto (las 6 dimensiones del curso)

| Dimensión | Impacto | Detalle |
|---|---|---|
| **Alcance** | Bajo | 2 requisitos nuevos, 2 modificados, 1 HU y 2 criterios de aceptación. Sigue dentro del objetivo del Charter: es gestión de la cartera RER, no contabilidad completa. |
| **Tiempo** | +1 día hábil en A10 (ruta crítica, holgura 0) | A10 «Cartera de clientes y periodos» pasa de 3 a 4 días de trabajo. Si no se compensa, la fecha final se corre 1 día y el plazo es fijo. **Propuesta: intensificación (crashing)**: Mario hace 8 h adicionales dentro de los 3 días de A10 y la fecha final se mantiene. No se propone ejecución rápida (fast tracking) porque A11 depende de que la cartera exista. |
| **Costo** | S/ 440.00 | Mario 8 h × S/ 35 = S/ 280; Enzo (casos de prueba) 3 h × S/ 25 = S/ 75; Miguel (actualizar el plan QA) 1 h × S/ 25 = S/ 25; Diego (requisitos y documentación) 2 h × S/ 30 = S/ 60. Sale de la reserva de contingencia: S/ 1,347.50 → S/ 907.50. El total sigue por debajo del límite de S/ 15,000. |
| **Recursos** | Bajo | Mario: más horas en A10. Contador: 30 min para validar el cambio. |
| **Riesgos** | Baja uno y crea dos menores | Baja el riesgo de exposición de datos entre clientes (RNF-03). Nuevo RC-1: menos separación de funciones, porque la misma persona configura y aprueba reglas → mitigación: bitácora de auditoría y motivo obligatorio. Nuevo RC-2: un practicante que deja el estudio con empresas asignadas → mitigación: el sistema exige reasignarlas antes de desactivarlo. |
| **Calidad** | Positivo | Más pruebas de seguridad (CA-11 y CA-12 en A20); se conserva la trazabilidad al no borrar. |

## 6. Alternativas para la decisión

| Opción | Qué se aprueba | Efecto |
|---|---|---|
| **A (recomendada)** | Todo el cambio (RF-01, RF-19, RF-20, RS-01 y HU-19) | +S/ 440 de la contingencia; fecha sin cambio gracias al crashing |
| B | Solo la asignación de cartera (RF-01, RF-19, RS-01); la baja de empresas queda para después del cierre | ≈ S/ 275 (Mario 4 h, Enzo 2 h, Miguel 1 h, Diego 2 h); A10 sin días extra |
| C | Rechazar | Cualquier practicante ve todos los clientes; queda sin definir qué pasa cuando un cliente se va |

## 7. Decisión

| Rol | Nombre | Decisión (Aprobado / Rechazado / Aprobado con cambios) | Fecha | Firma |
|---|---|---|---|---|
| Sponsor y Jefe del Proyecto Cliente | Javier Huaraca Herrera | | | |
| Jefe del Proyecto | Diego Blas Quispetito Herrera | Recomienda la opción A | 20/10/2026 | |
| Consultado: Desarrollador | Mario Rojas Cardenas | | | |
| Consultado: QA | Miguel Angel Haro Aguayo | | | |

## 8. Si se aprueba: qué se actualiza (con nueva versión de cada documento)

| Documento | Cambio | Responsable |
|---|---|---|
| Requisitos y alcance (Word y Excel) | RF-01, RS-01, RF-19, RF-20, HU-19, CA-11 y CA-12; matriz de trazabilidad | Diego |
| EDT y diccionario (A10) | Descripción y criterio de aceptación de A10 | Diego |
| Cronograma | A10 con la nota de crashing (8 h extra), sin cambio de fecha | Diego |
| Costos | Contingencia de S/ 1,347.50 a S/ 907.50 | Diego |
| Riesgos | RC-1 y RC-2 | Diego |
| A05 Arquitectura y seguridad | Matriz de permisos 8.2 (Contador + Administrador, alta y baja de empresas) | Mario |
| A06 Prototipo | Mensaje 2 de Base44 (ya redactado) | Diego |
| A07 Modelo de datos | Usuario con varios roles; asignación de cartera; estado de la empresa (activa o de baja, fecha y motivo) | Mario |
| A08 Plan QA | Casos CA-11 y CA-12; CA-08 por cartera | Miguel |

## 9. Registro de cambios del proyecto

| ID | Fecha | Descripción | Solicitante | Impacto (tiempo / costo) | Decisión | Fecha de decisión | Estado |
|---|---|---|---|---|---|---|---|
| SC-01 | 20/10/2026 | Contador como administrador, asignación de cartera, alta y baja de empresas | Jefe de Proyecto | 0 días (crashing) / S/ 440 | Pendiente | | Abierta |
