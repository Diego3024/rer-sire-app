# Copia 1 · Proyecto con la solicitud de cambio SC-01 aplicadas (versión 1.1)

Esta carpeta muestra **cómo queda el proyecto si se aprueban** la SC-01 y la SC-01 (opción 1). La carpeta original («Automatizacion del SIRE - Grupo») conserva la línea base v1.0 sin cambios.

## Cronograma: misma fecha de inicio, duraciones ampliadas

Se mantiene el inicio del 12/10/2026 y se trabaja con días de 8 h. El cronograma usa días completos, así que las horas se redondean a días.

| Actividad (ruta crítica) | Antes | Ahora | Motivo | Horas |
|---|---|---|---|---|
| A10 Cartera de clientes y periodos | 3 días | 5 días | SC-01: titular y apoyo, alta y baja, periodo automático | +12 h (≈1.5 días → 2) |
| A11 Importación SIRE | 3 días | 4 días | SC-01: sincronización por CAR y moneda | +8 h |
| A17 Cálculo de la declaración | 5 días | 6 días | SC-01: resúmenes y liquidación del FV 621 | +8 h |
| A19 Pruebas de integración | 4 días | 5 días | SC-01: casos CA-14 a CA-16 | +6 h (QC) |
| **Total** | | **+5 días hábiles** | | |

- Las 12 h de la SC-01 son ~1.5 días; la SC-01 (opción 1) suma otros 3 días.
- **Cierre:** 08/01/2027 la última actividad y **11/01/2027 el hito** (antes 01/01 y 04/01/2027). El proyecto pasa de 12 a **13 semanas**.
- ⚠️ El Charter fija un plazo de 12 semanas, así que la nueva fecha de cierre **debe aprobarla el Sponsor**. La alternativa sin mover la fecha es la intensificación del cronograma (*crashing*: horas extra), que está descrita en la versión anterior de las SC.

## Costos (opción 1 de la SC-01)

| Concepto | v1.0 | v1.1 |
|---|---|---|
| Horas del equipo TI | 413 h | 461 h (+48 h) |
| Mano de obra | S/ 13,055.00 | S/ 14,580.00 |
| Infraestructura | S/ 420.00 | S/ 420.00 (13 semanas siguen siendo 3 mensualidades) |
| Costo directo | S/ 13,475.00 | S/ 15,000.00 |
| Contingencia | S/ 1,347.50 | **S/ 0.00** (consumida por los cambios) |
| Total | S/ 14,822.50 | **S/ 15,000.00** (igual al límite) |

Horas añadidas por persona:
- **Mario:** +30 h (A10 +12, A11 +6, A13 +2, A15 +2, A17 +8).
- **Enzo:** +10 h (A19 +6, A20 +4).
- **Miguel:** +3 h (A08).
- **Diego:** +5 h (A04).

## Archivos modificados en esta copia

| Archivo | Qué cambió |
|---|---|
| `01. PLANIFICACIÓN/PLAN DE TRABAJO/Cronograma_…xlsx` | Duraciones de A10, A11, A17 y A19; descripciones de las actividades afectadas; CPM y fechas recalculados por sus fórmulas; PERT de A17; Gantt ampliado hasta el 11/01/2027; resumen (65 días y hito). |
| `01. PLANIFICACIÓN/PLAN DE TRABAJO/Planificacion_…EDT_COSTOS_HH.docx` | Fechas de todo el diccionario de la EDT, duraciones, CPM, PERT, horas por persona y actividad, distribución mensual, contingencia, catálogo de requisitos (RF-19 a RF-26 y modificados), índice de HU y fichas HU-19 a HU-21. |
| `01. PLANIFICACIÓN/PROJECT CHARTER/…docx` | Plazo de 13 semanas, término 11/01/2027, fechas de los objetivos y de las fases, tabla de costos. Lleva una nota de versión. |
| `01. PLANIFICACIÓN/REQUISITOS Y ALCANCE/…Validado.xlsx` | Resumen (42 requisitos, 21 HU, 65 días); cronograma preliminar y semana S13; PERT; camino crítico; 10 requisitos modificados y 8 nuevos; HU-19 a HU-21 (lista, índice y fichas). |
| `01. PLANIFICACIÓN/REQUISITOS Y ALCANCE/…Aceptacion_RER_SIRE.docx` | Requisitos modificados y nuevos, alcance incluido, restricción de plazo, criterios CA-11 a CA-17 y trazabilidad. |
| `03. SEGUIMIENTO/CONTROL DE CAMBIOS/` | SC-01 v2.0, con el impacto en tiempo como ampliación de duraciones. |

Sin cambios: Business Case, plantillas de riesgos, RACI, backlog y ejemplos de otros proyectos. Los riesgos nuevos (RC-1 a RC-6) están descritos en las SC; las plantillas de riesgos del grupo siguen vacías o con el ejemplo original.
