# Análisis del flujo real del contador (Excel de julio 2026) y cambios que implica

> Actualizado el 23/10/2026: el Excel es de una empresa MYPE y se usa solo como referencia del flujo (O-1 resuelto). La SC-01 ya está en Word (`03. SEGUIMIENTO/CONTROL DE CAMBIOS/SC-01_Solicitud_de_cambio_v1.1.docx`).

**Archivos analizados:**
1. `SIRE RC-RV 07-2026.xlsx`: lo que el contador baja de SIRE y deja limpio.
2. `LIQ IMPTO JULIO LLANOS SHILTON 2026.xlsx`: el libro donde arma los resúmenes y la liquidación mensual (PDT 621).

> ⚠️ **Los Excel tienen datos reales** (RUC, nombres y proveedores reales). Según HU-18, el piloto usa datos **anonimizados**. Antes de copiar cualquier fila al prototipo, a Base44 o a un documento del curso, cambia los RUC y las razones sociales por datos ficticios y conserva los montos.

---

## 1. Cómo trabaja hoy el contador (paso a paso)

### Paso 1 · Trae de SIRE y limpia (archivo `SIRE RC-RV`)
Dos hojas, una por registro, ya depuradas: solo quedan los comprobantes válidos del periodo y las columnas útiles.

| Hoja | Comprobantes | Columnas que conserva |
|---|---|---|
| **RV 07-2026** (ventas) | 5 boletas EB01-14 a EB01-18 | RUC, razón social, periodo, **CAR SUNAT**, fecha de emisión, tipo de comprobante, serie, número, BI gravada, IGV, total, moneda y tipo de cambio |
| **RC 07-2026** (compras) | 11 facturas + 1 declaración de mensajería o courier (tipo 53) | Las anteriores más fecha de vencimiento o pago, año (de la declaración aduanera), tipo y número de documento del proveedor, razón social del proveedor, **BI gravado DG, IGV DG, valor de adquisición no gravado**, total, moneda y tipo de cambio |

**Totales:**
- Ventas: BI S/ 993.73, IGV S/ 178.88, total S/ 1,172.61.
- Compras: BI gravada S/ 1,328.87, IGV S/ 239.16 y no gravado 404.63 (ver la observación O-2).

**El CAR SUNAT** (Código de Anotación de Registro, por ejemplo `2060509665501FB010000063879`) identifica **un comprobante de forma única** en SIRE. Es la llave para saber, al volver a traer los datos, cuáles siguen y cuáles se excluyeron (punto 3.3).

### Paso 2 · Copia los comprobantes al libro de liquidación
Las hojas «Reg compras» y «Reg Ventas» son copia de lo anterior.

### Paso 3 · Resume compras y ventas («ResúmenRC» y «ResúmenRV»)
| Resumen | Clasificación que usa |
|---|---|
| Compras | **Internas**: nacional 18 %, nacional 10 % (Ley 31556) · **Importadas** · no gravadas · total |
| Ventas | Ventas gravadas · descuentos con nota de crédito · no gravadas · total |

### Paso 4 · Liquida el IGV y la Renta («Liq Imptos», formato del PDT 621)

**IGV**

| Concepto | Base | IGV | Base redondeada | IGV redondeado |
|---|---|---|---|---|
| Ventas brutas afectas | 993.73 | 178.87 (= base × 18 %) | 994 | 179 |
| Descuentos con NC de periodos anteriores | 0 | 0 | 0 | 0 |
| Compras internas a ventas gravadas exclusivamente | 1,328.87 | 239.20 (= base × 18 %) | 1,329 | 239 |
| Compras a ventas gravadas exclusivamente, 10 % Ley 31556 | 0 | 0 | | |
| Compras a ventas gravadas **y no gravadas** (usa coeficiente) | 0 | 0 | | |
| Compras importadas | 0 | 0 | | |

Con esos datos:
- **Tributo del periodo** = IGV de ventas − IGV de compras = 178.87 − 239.20 = **−60.33**.
- **Saldo a favor del periodo anterior** = −1,528.
- **Saldo a favor** = −1,588.33.
- Retenciones y percepciones del periodo y de periodos anteriores: líneas preparadas, hoy en 0.

**Renta (en este Excel):** ingresos netos 994 × **coeficiente 0.01** (dato de «Información General») = **S/ 10**. Ese 1 % es del Régimen MYPE Tributario, porque el Excel es de una empresa MYPE. **En nuestro sistema, que es solo para empresas RER, la Renta es la base imponible de ventas × 1.5 % (RF-13).** Con los datos de julio sería 994 × 1.5 % = S/ 14.91.

**Operaciones inafectas:** ventas no gravadas 0; compras inafectas internas 404.63.

---

## 2. Observaciones del análisis (para validar con el contador)

| # | Observación | Por qué importa para el sistema |
|---|---|---|
| O-1 | **La Renta usa un coeficiente de 1 % (0.01), no el 1.5 % del RER.** **Resuelto el 23/10/2026:** Diego confirmó que el Excel es de una empresa del Régimen MYPE Tributario y que se envió solo como ejemplo del flujo de trabajo. | El proyecto sigue siendo solo RER (exclusión W-02): RF-13 se mantiene en 1.5 %. Del Excel se toma el flujo de trabajo, no la tasa. |
| O-2 | **El comprobante tipo 53 está en dólares (404.63, con tipo de cambio 3.408) y se suma como si fueran soles.** Equivale a S/ 1,378.98. Es una declaración aduanera de mensajería o courier (una importación), no una DUA (la DUA es el tipo 50). En el Excel figura como «compra interna inafecta». **Resuelto en la sección 8.1.** | El sistema convierte a soles con el tipo de cambio que trae SIRE y lo trata como importación no gravada: no toca el IGV ni la Renta. |
| O-3 | **El IGV se recalcula como base × 18 %** (compras 239.20) en lugar de sumar el IGV de cada comprobante (239.16). **Resuelto en la sección 8.2:** se usan los dos, cada uno en su lugar. | En los registros, el IGV de cada comprobante, tal como viene de SUNAT; en la liquidación, la casilla 101 o 108 = base redondeada × 18 %, igual que el Formulario 621. |
| O-4 | **El PDT se llena con montos redondeados a soles enteros** (994, 179, 1,329, 239). | El cálculo muestra las dos columnas, exacta y redondeada; la comparación con SUNAT se hace con la redondeada. |
| O-5 | **Existe la categoría IGV 10 % (Ley 31556)** y la de «compras a ventas gravadas y no gravadas» con coeficiente (prorrata). | La clasificación de compras debe incluirlas, aunque en julio estén en 0. |
| O-6 | **Retenciones, percepciones y el saldo a favor anterior se escriben a mano.** **Resuelto en la sección 8.3.** | El saldo a favor anterior (casilla 145) se arrastra solo de la casilla 184 del mes anterior declarado en el sistema; el primer mes se escribe a mano. Retenciones y percepciones se registran cada mes. |
| O-7 | La hoja «Presentación» menciona otra empresa («Tradel Service SRL»). | Es una plantilla reutilizada; no afecta el cálculo. |

### Casilla 184 (resuelto con la guía oficial de SUNAT del Formulario Virtual 621)

Según la «Ayuda para el registro del Formulario Virtual N° 621» de SUNAT, la casilla 184 es el **IGV: tributo a pagar o saldo a favor**, y el formulario la calcula solo: **C184 = C140 − C145**.

| Casilla | Qué es | Julio 2026 (Excel) | Fila del Excel del contador |
|---|---|---|---|
| 100 | Ventas netas gravadas · base imponible | 994 | Ventas brutas (base redondeada) |
| 101 | Ventas netas gravadas · IGV | 179 | Ventas brutas (IGV redondeado) |
| 107 | Compras netas destinadas a ventas gravadas · base | 1,329 | Compras a ventas gravadas exclusivamente |
| 108 | Compras netas destinadas a ventas gravadas · IGV | 239 | Ídem (IGV) |
| 140 | Impuesto resultante (ventas − compras) = C101 − C108 | −60 | «Tributo a pagar» (−60.33) |
| 145 | Saldo a favor del periodo anterior | 1,528 | «(−) Saldo a favor período anterior» (−1,528) |
| **184** | **Tributo a pagar o saldo a favor = C140 − C145** | **−1,588 (saldo a favor)** | **«Saldo a favor» (−1,588.33)** |
| 171 / 168 | Percepciones del periodo / de periodos anteriores | 0 | «(−) Percepciones…» |
| 179 / 176 | Retenciones del periodo / de periodos anteriores | 0 | «(−) Retenciones…» |
| 185 | Pagos previos | 0 | — |
| 188 / 189 | Total deuda IGV = C184 − (C171 + C168 + C179 + C176 + C185) + C187 (intereses) / importe a pagar | 0 (hay saldo a favor) | «Importe a pagar / Saldo a favor» |

**Renta en el Régimen Especial (RER):** casilla 301 = ingresos netos del mes; casilla 312 = 301 × 1.5 % (el formulario lo calcula); casilla 304 = tributo a pagar o saldo a favor de Renta.

**Qué significa para el sistema:** la comparación con SUNAT debe incluir al menos 100, 101, 107, 108, 140, 145, 184 y, para Renta, 301 y 312. Además, el sistema pide como datos del mes las percepciones, las retenciones y los pagos previos (171, 168, 179, 176 y 185), para llegar al importe a pagar (189). Si el saldo de 184 es negativo, es saldo a favor y pasa como casilla 145 del mes siguiente.

---

## 3. Cómo debe trabajar el sistema (flujo corregido con tu explicación)

### 3.1 Traer de SIRE
El practicante descarga la propuesta del mes (o importa el archivo). Ejemplo: llegan **50 comprobantes de compras** y **N de ventas**.

### 3.2 Revisar compras con el cliente (el corazón del trabajo)
El practicante coordina con el dueño de la empresa qué compras son válidas. Ejemplo del contador: combustible pagado con dinero de la empresa para un vehículo que no está a nombre de la empresa. Ese gasto no es válido, y si SUNAT lo detecta puede fiscalizar.

Cada compra queda en uno de estos estados:

| Estado | Qué significa | Quién |
|---|---|---|
| **Por revisar** | Recién traída | ⚙ sistema |
| **Contabilizar** | Válida; entra al cálculo del mes | Practicante (o contador de apoyo) |
| **Excluida** | No es válida para la empresa; **motivo obligatorio** (por ejemplo, «vehículo no está a nombre de la empresa») | Practicante |
| **Eliminada** | **Se borra del sistema por completo** (decisión de Diego del 23/10/2026). Antes, un mensaje lo advierte. Para recuperarlo, se vuelve a traer de SIRE: si sigue en SUNAT, llega como «Por revisar», sin contabilizar ni excluir. En la auditoría solo queda una línea con quién lo eliminó, cuándo y qué comprobante era (CAR, RUC, serie-número e importe), para no romper la trazabilidad (RF-15) | Practicante o contador |

Hay acciones masivas: seleccionar varias y «Contabilizar» o «Excluir».

**Excluir o eliminar:** excluir es lo seguro y se puede revertir; es la opción para un practicante nuevo que todavía no domina el sistema. Eliminar borra el comprobante. El mensaje de confirmación dice:

> «¿Eliminar el comprobante FB01-63879 de GRIFOS CHAVEZ E.I.R.L. (S/ 100.00)? Se eliminará del sistema por completo: sus datos, su estado y sus comentarios. Solo podrás recuperarlo volviendo a traerlo de SIRE, si todavía figura en SUNAT. Si no estás seguro, usa Excluir.» Botones: [Cancelar] [Eliminar definitivamente]

**Ojo con la sincronización:** si se elimina un comprobante que sigue en la propuesta de SUNAT, volverá a aparecer como «Por revisar» la próxima vez que se traigan los datos. Si no debe volver, hay que excluirlo también en SUNAT o dejarlo excluido en el sistema.

### 3.3 Volver a traer de SIRE después de limpiar en SUNAT
Si el practicante limpia la propuesta en el portal de SUNAT (de 50 quedan 20) y vuelve a traerla, el sistema **compara por CAR**:
- los **20 que siguen** se mantienen con su estado y sus comentarios;
- los **30 que ya no vienen** pasan a **Excluidos** con el motivo automático «Excluido en SIRE (ya no figura en la propuesta del 18/09/2026)»; ahí quedan esperando ser eliminados o se dejan;
- si aparece uno nuevo, entra como «Por revisar» con la etiqueta «Nuevo en SIRE».

### 3.4 Ventas
- **Todas las ventas llegan marcadas para contabilizar**; un botón «Seleccionar todo → Contabilizar».
- Aun así, se puede **desmarcar una venta** que SUNAT agregó y que no es de la empresa (caso raro pero posible). Esa venta pasa a Excluida con motivo.
- Notas de crédito: se enlazan a su comprobante y restan en «Descuentos con NC».

### 3.5 Alertas automáticas (lo que antes llamé «Excepciones»)
No deciden nada: **avisan** para que el practicante decida mejor. Ejemplos:
- comprobante repetido (el mismo CAR o la misma serie y número);
- proveedor No Habido;
- IGV que no es el 18 % de la base;
- comprobante en dólares sin tipo de cambio;
- importación (DUA tipo 50 o courier tipo 53) que hay que clasificar;
- compra con IGV del 10 %;
- monto inusual.

### 3.6 Resúmenes y cálculo (igual que su libro)
Con **solo los contabilizados**, el sistema arma:
- el **Resumen de compras**: internas 18 %, internas 10 %, a ventas gravadas y no gravadas, importadas y no gravadas;
- el **Resumen de ventas**: gravadas, NC y no gravadas;
- la **Liquidación PDT 621**: montos exactos y redondeados; tributo; saldo a favor anterior; retenciones y percepciones; importe a pagar o saldo a favor; y Renta RER (1.5 % de la base imponible de ventas).

Después, la comparación casilla por casilla con SUNAT y la validación del contador.

### 3.7 Exportar a Excel (nuevo)
Las medianas empresas usan estos datos para su contabilidad completa, que no es tarea del sistema, así que todo se puede exportar:
- compras **contabilizadas**, compras **excluidas** (con motivo) y ventas, con las mismas columnas del SIRE más estado y motivo;
- Resumen de compras, Resumen de ventas y Liquidación, con el **mismo formato de las hojas del contador** (ResúmenRC, ResúmenRV y Liq Imptos), para que no cambie su forma de leerlos.

Quién exporta: el practicante, solo sus empresas; el contador, todas.

---

## 4. Reglas del estudio, explicadas

Una **regla** es una revisión automática que el sistema hace a cada comprobante apenas llega, como lo haría un contador con experiencia que mira la lista. Ejemplos con este Excel:

| Regla | Qué revisa | Ejemplo | Qué hace el sistema |
|---|---|---|---|
| Duplicado | El mismo CAR, o el mismo RUC, serie y número, dos veces | La misma factura de grifo cargada dos veces | Alerta y propone excluir la copia |
| Proveedor No Habido | La condición del proveedor en SUNAT | — | Alerta crítica |
| IGV distinto del 18 % | Que el IGV sea el 18 % de la base (con tolerancia de céntimos) | 67.82 de base y 12.21 de IGV: diferencia de 0.002, dentro de la tolerancia | Alerta solo si supera la tolerancia |
| Moneda extranjera | Comprobantes en USD | El courier de 404.63 USD | Convierte a soles con su tipo de cambio y lo muestra |
| Importación | Tipo 50 (DUA) o 53 (mensajería o courier) | El courier 235-2026-17946205 | La propone como importación; si no tiene IGV, como no gravada |
| IGV 10 % | Restaurantes y hoteles, Ley 31556 | — | La clasifica en la fila del 10 % |

**¿Por qué «versionadas»?** Si el contador cambia una regla (por ejemplo, sube la tolerancia de 0.10 a 0.50), los meses ya cerrados conservan la **versión** con la que se revisaron. Así, si SUNAT pregunta por julio, se puede explicar exactamente con qué criterio se hizo. La regla nueva solo aplica de ahí en adelante.

**Lo que una regla NO puede hacer:** saber si el vehículo del combustible es de la empresa. Eso lo decide una persona con el cliente (paso 3.2). Las reglas ayudan; no reemplazan esa conversación.

---

## 5. Qué cambia frente a la línea base (para el control de cambios)

Conviene separarlo en **dos solicitudes**. El curso pide analizar el impacto de cada cambio por separado, y así el Sponsor puede aprobar una y no la otra.

### SC-01 (ampliada) · Usuarios, empresas y asignaciones
- Contador y administrador en la misma persona (varios roles por usuario).
- Asignación de empresas a practicantes **con titular y apoyo temporal** (punto 6.1).
- El contador puede asignarse como apoyo en una empresa.
- Alta, baja y reactivación de empresas.
- Las credenciales SIRE las registran el contador o el administrador.

### SC-01 (nueva) · Flujo de comprobantes, liquidación y exportación
- Estados de comprobante Por revisar / Contabilizar / Excluida / Eliminada (borrado del sistema, con una línea en la auditoría), con acciones masivas (cambia RF-09, RF-10, RF-11 y RF-12).
- **Sincronización por CAR** al volver a traer de SIRE (nuevo requisito).
- Ventas preseleccionadas para contabilizar, con opción de desmarcar.
- Resúmenes y liquidación con el formato del contador: categorías de compras (18 %, 10 %, prorrata, importadas, no gravadas), NC, montos redondeados, retenciones, percepciones y saldo a favor anterior (cambia RF-13 y RF-14).
- **Exportación a Excel** de contabilizados, excluidos, resúmenes y liquidación (nuevo requisito).
- Impacto mayor: toca A13–A18, en la ruta crítica. El análisis de impacto se hace ya que las preguntas están resueltas (sección 8).

---

## 6. Decisiones de Diego sobre el anexo de módulos (22/10/2026)

### 6.1 Ausencia de un practicante
- Cada empresa tiene **un titular** y, si hace falta, **un apoyo temporal**.
- El contador asigna al practicante 2 como apoyo mientras el practicante 1 no está.
- Cuando el practicante 1 vuelve, el contador quita el apoyo.
- Si el practicante 1 no vuelve, el contador convierte al practicante 2 en titular.
- Todo lo que hizo el practicante 1 sigue con su nombre en la trazabilidad; nada se reasigna ni se borra.

### 6.2 El contador como apoyo
El contador siempre revisa todas las empresas. Además, **por orden de la dirección del estudio**, puede quedar asignado como apoyo en una empresa y trabajar el mes como un practicante hasta que se contrate a alguien.

### 6.3 Credenciales SIRE
**Las registran el contador o el administrador; el practicante, nunca.** Coincide con lo que propones. Además:
- el sistema exige el segundo factor al registrarlas;
- pide confirmar que el cliente autorizó el acceso;
- registra quién las cambió.

Si en el futuro el administrador fuera otra persona, igual podría registrarlas.

### 6.4 ¿Quién abre el mes?
**Recomendación: que el sistema cree el mes automáticamente el día 1 para todas las empresas activas, en estado «Pendiente».** El practicante solo empieza a trabajarlo («Obtener datos»).

Así ninguna empresa queda olvidada: el Panel del mes muestra desde el día 1 qué empresas no han empezado y cuánto falta para su vencimiento. Si el practicante abre el mes a mano y lo olvida, el sistema no puede avisar porque el mes no existe.

Si prefieres que lo abra el practicante, el panel tendría que comparar empresas activas frente a meses abiertos para alertar; se puede, pero es más frágil.

---

## 7. Preguntas para el contador antes de la SC-01

1. ~~Régimen de LLANOS~~: resuelto, es MYPE Tributario y se usó solo como ejemplo (O-1).
2. ~~Importación en dólares~~: resuelto (sección 8.1). Solo falta que el contador confirme en qué casilla la pone, 119 o 120; no cambia el impuesto.
3. ~~IGV~~: resuelto (sección 8.2).
4. ~~Casilla 184~~: resuelto con la guía de SUNAT (C184 = C140 − C145). Ver la sección 2.
5. ~~Saldo a favor anterior~~: resuelto (sección 8.3).
6. ~~Eliminar un comprobante~~: resuelto por Diego, se borra del sistema con un mensaje de confirmación y una línea en la auditoría. Ver 3.2.


---

## 8. Respuestas a las preguntas pendientes (23/10/2026)

Fuentes: la ayuda oficial de SUNAT para el Formulario Virtual 621, el catálogo de tipos de comprobante y las reglas que ya usa SISCONT Web, el sistema en el que se inspira este proyecto.

### 8.1 Comprobante de importación en dólares (pregunta 2)

- **Qué es:** en el catálogo de comprobantes de SUNAT, el **tipo 50 es la DUA** (importación definitiva) y el **tipo 53 es la declaración de mensajería o courier**. El comprobante del Excel (235-2026-17946205) es un **courier**: una importación que llegó por mensajería. En mi análisis anterior lo llamé DUA por error.
- **Moneda:** los registros y el Formulario 621 van en soles. SIRE ya trae la moneda y el tipo de cambio de cada comprobante (aquí, 3.408), así que el sistema convierte: 404.63 × 3.408 = **S/ 1,378.98**. Así lo hace SISCONT al leer SIRE: toma la moneda y el tipo de cambio que vienen con cada comprobante.
- **Cómo se trata:** no trae IGV (todo es «valor de adquisición no gravado»), así que **no da crédito fiscal ni cambia el IGV ni la Renta**. Por eso el error de moneda del Excel no alteró el impuesto, pero sí el total de compras.
  - Si una importación sí trae IGV (DUA con base gravada), va a las casillas 114 y 115 («compras netas importadas destinadas a ventas gravadas»), no a la 107.
- **Proveedor:** SISCONT exige que el courier tenga un tercero (proveedor o agencia de aduanas), porque puede llegar sin RUC. Conviene la misma alerta aquí.
- **Lo único que confirma el contador:** si pone el monto no gravado en la casilla 120 («compras internas no gravadas», como en su Excel) o en la 119 (importaciones). No cambia el impuesto a pagar.

### 8.2 IGV: ¿base × 18 % o suma del IGV de cada comprobante? (pregunta 3)

**Se usan los dos, cada uno en su lugar:**

| Dónde | Qué IGV se usa | Por qué |
|---|---|---|
| Lista de compras y ventas, y exportación a Excel | **El IGV de cada comprobante tal como viene de SUNAT** (por ejemplo, 15.25 sobre una base de 84.75) | En SISCONT se corrigió un error crítico por recalcular ese IGV: el comprobante del grifo de 84.75 + 15.25 = 100.00 terminaba como 15.26 y 100.01. La regla quedó así: **el IGV oficial de SUNAT nunca se recalcula.** |
| Liquidación (casillas 101 y 108) | **Base redondeada × 18 %**, porque así lo calcula el Formulario 621: «el sistema calcula el monto del IGV que resulta de aplicar la tasa del impuesto al monto declarado en la casilla 100» (y lo mismo la 108 con la 107) | Es lo que hace el Excel del contador: 994 × 18 % = 179 y 1,329 × 18 % = 239 |
| Control | La diferencia entre la suma del IGV de los comprobantes y el IGV de la casilla se muestra como **informativa** (julio: 239.16 frente a 239) | No es una discrepancia crítica: es el efecto del redondeo del formulario |

**La regla de discrepancia crítica** («IGV con diferencia mayor a S/ 1.00») compara el cálculo del sistema con lo que muestra SUNAT en el formulario, casilla por casilla, no la suma de los comprobantes.

### 8.3 Saldo a favor del periodo anterior (pregunta 5)

- **Qué es:** la casilla 145 es «el saldo a favor que el contribuyente haya tenido en el período o mes anterior». Es la casilla 184 del mes anterior cuando salió negativa: en julio, 184 = −1,588, así que la 145 de agosto será **1,588**.
- **Cómo lo hace el sistema:**
  1. Si el mes anterior está **Declarado** en el sistema y su casilla 184 es saldo a favor, el sistema **pone ese monto automáticamente** en la 145 del mes nuevo, con la nota «arrastrado de Julio 2026».
  2. Si es el primer mes de la empresa en el sistema, o el mes anterior no se trabajó aquí, el practicante **lo escribe a mano** con el dato de la constancia del Formulario 621 anterior y el contador lo valida.
  3. Si el contador corrige un mes ya declarado (rectificatoria), el sistema avisa que el saldo arrastrado al mes siguiente cambió.
- **Lo mismo** con las retenciones y percepciones de periodos anteriores no aplicadas (casillas 176 y 168): se arrastran del mes anterior si existen.
- **La comparación con SUNAT** incluye la casilla 145: si el formulario muestra un saldo distinto del arrastrado, el sistema lo marca para revisión.

### Fuentes
- SUNAT, «Ayuda para el registro del Formulario Virtual N° 621»: https://www.sunat.gob.pe/operacLinea/ayudas/Ayuda_621_IGV_Renta_Mensual.pdf
- SISCONT Web: catálogo de tipos de comprobante (50 = DUA, 53 = mensajería o courier), lectura de moneda y tipo de cambio desde SIRE, y la regla «el IGV oficial de SUNAT no se recalcula».
