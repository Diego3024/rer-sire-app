# SC-01 · Anexo: módulos del sistema y qué hace cada rol

Borrador para revisar **antes** de oficializar la SC-01. Describe en palabras sencillas qué módulos tendrá la plataforma y qué puede hacer cada rol en cada uno.

- **Base:** requisitos validados (RF/RS/HU), A05 Arquitectura y seguridad y la propuesta de la SC-01.
- **«(SC-01)»** marca lo que se agrega o cambia con la solicitud. Lo que no lleva esa marca ya estaba en la línea base.

## Los roles

| Rol | Quién | En una frase |
|---|---|---|
| **Practicante** | Los 5 practicantes | Prepara el mes de **sus** empresas asignadas: trae los datos, revisa, propone y lo deja listo para el contador |
| **Contador** | Javier Huaraca | Revisa, aprueba y cierra el mes de **todas** las empresas; es el responsable tributario |
| **Administrador** | Javier Huaraca (SC-01) | Administra el estudio dentro del sistema: usuarios, empresas, asignaciones y reglas |

**Con la SC-01, Javier tiene los roles Contador y Administrador a la vez** y ve la unión de ambas columnas. Se mantienen los tres roles por si el estudio contrata más adelante a otra persona para administrar: bastaría con darle ese rol.

**Leyenda:** ✅ puede · 👁 solo consulta · ❌ no puede · ⚙ lo hace el sistema solo

---

## 1. Acceso al sistema
**Qué es:** la puerta de entrada (correo y contraseña, y un código del celular para los roles críticos).

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ingresar con correo y contraseña | ✅ | ✅ | ✅ |
| Código de verificación (2FA) | Opcional | Obligatorio | Obligatorio |
| Recuperar la contraseña por correo | ✅ | ✅ | ✅ |
| Cambiar su propia contraseña | ✅ | ✅ | ✅ |

⚙ El sistema bloquea la cuenta 15 minutos tras 5 intentos fallidos, cierra la sesión tras 30 minutos sin uso y registra cada ingreso.

## 2. Usuarios del estudio
**Qué es:** la lista de personas que pueden entrar al sistema y con qué rol.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Crear un usuario (nombre, correo, rol, contraseña temporal) | ❌ | ❌ | ✅ |
| Cambiar el rol de un usuario | ❌ | ❌ | ✅ |
| Dar dos roles a una misma persona **(SC-01)** | ❌ | ❌ | ✅ |
| Desactivar a un usuario (por ejemplo, un practicante que se va) | ❌ | ❌ | ✅ (antes debe reasignar sus empresas) **(SC-01)** |
| Ver la lista de usuarios | ❌ | 👁 | ✅ |

## 3. Empresas clientes y cartera **(SC-01)**
**Qué es:** el registro de las empresas RER que atiende el estudio y el reparto de esas empresas entre los practicantes.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ver la lista de empresas | 👁 solo las suyas | 👁 todas | ✅ todas |
| Registrar una empresa nueva (RUC, razón social, domicilio) | ❌ | ❌ | ✅ |
| Editar los datos de una empresa | ❌ | ❌ | ✅ |
| Asignar el practicante **titular** de la empresa | ❌ | ✅ | ✅ |
| Asignar un **apoyo temporal** (otro practicante o el propio contador) mientras el titular no está | ❌ | ✅ | ✅ |
| Quitar el apoyo cuando vuelve el titular, o convertir el apoyo en titular si el titular no vuelve | ❌ | ✅ | ✅ |
| Dar de baja una empresa cuando deja de ser cliente (con motivo) | ❌ | ❌ | ✅ |
| Reactivar una empresa dada de baja | ❌ | ❌ | ✅ |
| Consultar el historial de una empresa dada de baja | ❌ | 👁 | 👁 |
| Borrar definitivamente | ❌ | ❌ | Solo cuando vence el plazo de conservación |

⚙ Lo que hizo cada practicante queda con su nombre en la trazabilidad aunque cambie la asignación; nada se reasigna ni se borra.

⚙ Al dar de baja una empresa, el sistema la saca del panel y de las búsquedas, le quita el practicante, borra sus credenciales SIRE y deja todo su historial en modo consulta.

## 4. Credenciales SIRE de cada empresa
**Qué es:** los datos de acceso a SUNAT que el sistema usa para descargar automáticamente la información de la empresa.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ver si la empresa tiene credenciales («configuradas el … por …») | 👁 | 👁 | 👁 |
| Registrar o reemplazar las credenciales | ❌ | ✅ | ✅ |
| Ver el valor de las credenciales | ❌ **nadie** | ❌ **nadie** | ❌ **nadie** |

⚙ Las credenciales se guardan cifradas y solo el sistema las usa en el momento de conectarse a SUNAT. Cada uso queda registrado.

## 5. Periodos (el mes de trabajo de cada empresa)
**Qué es:** la «carpeta» de cada empresa por mes (por ejemplo, Bodega San Martín · Agosto 2026), con su estado.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Abrir el mes de una empresa | ⚙ el sistema lo crea solo el día 1 para todas las empresas activas, en estado Pendiente | ⚙ | ⚙ |
| Empezar a trabajar el mes («Obtener datos») | ✅ titular o apoyo | ✅ | ❌ |
| Ver el estado del mes | 👁 las suyas | 👁 todas | 👁 todas |

Los estados van de Pendiente → Procesado con observaciones → En revisión humana → Validado/Aceptado → Declarado. Quién mueve cada estado se ve en los módulos 9 y 12.

## 6. Obtener datos (SIRE o archivo)
**Qué es:** traer los comprobantes de compras y ventas del mes.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Descargar automáticamente desde SIRE (API) | ✅ las suyas | ✅ | ❌ |
| Importar el archivo .txt / .csv descargado del portal (contingencia) | ✅ las suyas | ✅ | ❌ |
| Ver el historial de cargas (quién, cuándo, de dónde) | 👁 | 👁 | 👁 |

⚙ Si SIRE no responde, el sistema avisa y ofrece importar el archivo. Revisa que el RUC y el mes del archivo sean de la empresa correcta, avisa si el mismo archivo ya se cargó y guarda el original como evidencia.

## 7. Ordenar y aplicar reglas (automático)
**Qué es:** lo que antes se hacía a mano en Excel. El sistema deja solo las columnas útiles para el RER y revisa cada comprobante con las reglas del estudio: duplicados, proveedor No Habido, redondeos, fechas, tipo de cambio, anulados, correlativos y notas de crédito.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Lanzar el proceso (ocurre al cargar los datos) | ⚙ | ⚙ | ⚙ |
| Ver qué regla y qué versión se aplicó a cada comprobante | 👁 | 👁 | 👁 |

## 8. Reglas del estudio
**Qué es:** el catálogo de reglas que el sistema aplica, con sus versiones (cuándo empezó a regir cada una).

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Consultar las reglas y sus versiones | 👁 | 👁 | ✅ |
| Crear una versión nueva (por ejemplo, otro umbral de redondeo) | ❌ | Propone | ✅ |
| Aprobar y activar una versión | ❌ | ✅ | ❌ |

Con la SC-01, Javier hace los dos pasos (configurar y activar). Por eso el sistema le pide un motivo y lo registra (riesgo RC-1).

## 9. Revisión de comprobantes (contabilizar, excluir, eliminar) · cambia con la SC-01
**Qué es:** el trabajo central del mes. En compras, el practicante coordina con el dueño de la empresa qué comprobantes son válidos (por ejemplo, el combustible de un vehículo que no está a nombre de la empresa no es válido). En ventas, todo llega listo para contabilizar, pero se puede desmarcar una venta que no es de la empresa.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ver compras y ventas del mes con sus alertas | ✅ titular o apoyo | ✅ | 👁 |
| Marcar compras como **Contabilizar** (una o varias a la vez) | ✅ | ✅ | ❌ |
| Marcar como **Excluida**, con motivo obligatorio | ✅ | ✅ | ❌ |
| **Eliminar** un comprobante: se borra del sistema por completo, tras un mensaje de confirmación; solo queda una línea en la auditoría | ✅ | ✅ | ❌ |
| Recuperar un comprobante eliminado: se vuelve a traer de SIRE y llega como «Por revisar» (solo si sigue en SUNAT) | ✅ | ✅ | ❌ |
| Ventas: «Seleccionar todo → Contabilizar» o desmarcar una venta ajena | ✅ | ✅ | ❌ |
| Editar glosa, centro de costo o clasificación | ✅ | ✅ | ❌ |
| Modificar montos o IGV que vienen de SUNAT | ❌ **nadie** | ❌ **nadie** | ❌ **nadie** |

⚙ Al volver a traer de SIRE, el sistema compara por **CAR**: los comprobantes que siguen conservan su estado, los que ya no vienen pasan a Excluidos con el motivo «Excluido en SIRE» y los nuevos llegan como «Por revisar».

⚙ **Alertas automáticas** (duplicado, proveedor No Habido, IGV distinto del 18 %, dólares, importación (DUA o courier), IGV 10 %, monto inusual): no deciden; avisan para que la persona decida.

## 10. Exportar a Excel · nuevo con la SC-01
**Qué es:** descargar la información para que la empresa cliente la use en su contabilidad completa, que el sistema no lleva.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Exportar compras contabilizadas, excluidas (con motivo) y ventas | ✅ sus empresas | ✅ | ❌ |
| Exportar Resumen de compras, Resumen de ventas y Liquidación con el formato del contador | ✅ sus empresas | ✅ | ❌ |

## 11. Cálculo del mes y comparación con SUNAT
**Qué es:** el IGV a pagar (IGV de ventas − IGV de compras − saldo a favor) y la Renta RER (1.5 % de las ventas), comparados casilla por casilla con el Formulario 621: 100, 101, 107, 108, 140, 145 y 184 (tributo a pagar o saldo a favor = C140 − C145), y 301 y 312 para la Renta.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ver el cálculo | ✅ las suyas | ✅ | 👁 |
| Escribir los valores de SUNAT y registrar la comparación | ✅ | ✅ | ❌ |

⚙ Si hay una discrepancia crítica (IGV con más de S/ 1.00 de diferencia, RUC distinto o una venta faltante), el sistema no deja validar el mes.

## 12. Validación y declaración
**Qué es:** el cierre del mes. El sistema **nunca declara solo**.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Enviar el mes a revisión del contador | ✅ | ✅ | ❌ |
| Validar el mes | ❌ | ✅ | ❌ |
| Devolver el mes al practicante, con motivo | ❌ | ✅ | ❌ |
| Marcar como Declarado (tras presentar el Formulario 621 en SUNAT) | ❌ | ✅ | ❌ |
| Reabrir un mes validado o declarado (rectificatoria), con motivo | ❌ | ✅ | ❌ |

## 13. Panel del mes
**Qué es:** la pantalla de inicio, con el avance de todas las empresas del mes, vencimientos y alertas.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ver el panel | ✅ solo sus empresas **(SC-01)** | ✅ todas | 👁 todas |

## 14. Trazabilidad y auditoría
**Qué es:** la historia de todo lo que pasó: quién cargó, qué regla se aplicó, quién cambió qué (antes y después), quién aprobó y quién declaró.

| Acción | Practicante | Contador | Administrador |
|---|---|---|---|
| Ver la historia del mes de una empresa | 👁 las suyas | 👁 | 👁 |
| Ver la bitácora completa del sistema (ingresos, accesos negados, cambios de rol, bajas) | ❌ | 👁 | 👁 |
| Modificar o borrar la bitácora | ❌ **nadie** | ❌ **nadie** | ❌ **nadie** |

---

## Resumen por persona

- **Ana (practicante):** entra, ve solo sus 2 empresas, trae los datos del mes, revisa excepciones, compras y ventas, registra la comparación con SUNAT y lo envía al contador. No crea empresas, no aprueba y no declara.
- **Javier (contador y administrador):**
  - Como administrador: crea a los practicantes, registra las empresas, las reparte, las da de baja cuando el cliente se va y mantiene las reglas.
  - Como contador: aprueba excepciones, valida, marca como declarado y reabre si hay rectificatoria.
  - También puede hacer él mismo el trabajo del practicante en cualquier empresa.

## Decisiones tomadas (22/10/2026)

1. **Ausencia de un practicante:** cada empresa tiene un titular y, si hace falta, un apoyo temporal. Lo asigna y lo retira el contador. La trazabilidad conserva quién hizo cada cosa.
2. **El contador puede trabajar como apoyo** en una empresa, por orden de la dirección, hasta que se contrate a un practicante. Además, siempre revisa todas las empresas.
3. **Credenciales SIRE:** las registran el contador o el administrador (con segundo factor); el practicante, nunca.
4. **El mes lo crea el sistema el día 1** (aprobado en la SC-01) y el practicante lo empieza a trabajar.
5. **Revisión de comprobantes y exportación a Excel:** pasan a la SC-01. Ver `02. EJECUCIÓN/REQUERIMIENTOS (ALCANCE)/Analisis_flujo_real_del_contador_Excel_julio_2026.md`.
