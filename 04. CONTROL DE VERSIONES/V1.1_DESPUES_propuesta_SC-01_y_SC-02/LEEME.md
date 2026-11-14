# V1.1 · DESPUÉS: propuesta con las solicitudes SC-01 y SC-02

Paquete del 23/10/2026 para presentar al asesor del curso. **Todavía no reemplaza la línea base.** Los documentos de la línea base (requisitos, EDT, cronograma, costos y riesgos) solo se actualizan si el Sponsor aprueba las solicitudes; mientras tanto, la línea base vigente es la de la carpeta V1.0.

| Carpeta | Contenido |
|---|---|
| `01_control_de_cambios/` | SC-01 v1.1 (usuarios, empresas, titular y apoyo, credenciales, periodo automático), SC-02 v1.0 (revisión de comprobantes, sincronización por CAR, eliminación, liquidación del FV 621, saldo a favor, moneda, exportación a Excel) y el anexo de módulos y roles |
| `02_diseno/` | A05 v1.1 (casilla 184 resuelta), diagramas y el prompt de Base44 v1.1 para el prototipo con los cambios |
| `03_analisis/` | Análisis del flujo real del contador (Excel de julio 2026), con las respuestas sobre la casilla 184, la importación en dólares, el IGV y el saldo a favor |

**Prototipo v1.1:** https://smart-rer-sync.base44.app (app nueva en Base44, creada con el prompt v1.1). La v1.0 se conserva en https://rer-control-pro.base44.app.

## Qué cambia frente a la V1.0

| Tema | V1.0 (antes) | V1.1 (después) |
|---|---|---|
| Roles | 3 roles separados | 3 roles; el contador es también administrador |
| Cartera | Sin asignación | Titular y apoyo temporal; el contador puede ser apoyo |
| Empresas | Sin reglas de alta y baja | Alta, baja (sin borrar el historial) y reactivación |
| Mes de trabajo | Sin regla | Lo crea el sistema el día 1 |
| Comprobantes | El sistema aplica reglas; el contador aprueba excepciones | La persona decide: Contabilizar, Excluir (con motivo) o Eliminar; las reglas solo alertan |
| Nueva descarga de SIRE | Sin regla | Sincronización por CAR |
| Cálculo | 4 casillas | Liquidación completa del FV 621, con redondeo, percepciones, retenciones y arrastre del saldo a favor |
| Exportación | «Generar archivos» | Excel de listas, resúmenes y liquidación |
| Presupuesto | S/ 14,822.50 planificado (incluye S/ 1,347.50 de contingencia) y S/ 177.50 sin comprometer | S/ 15,000.00: la SC-01 (S/ 635) y la SC-02 opción B (S/ 890) consumen toda la contingencia y el saldo sin pasar el límite, pero sin reserva para riesgos. La opción A de la SC-02 requiere subir el límite a S/ 15,320 |
| Fecha final | 04/01/2027 | 04/01/2027 (con intensificación del cronograma, *crashing*) |
