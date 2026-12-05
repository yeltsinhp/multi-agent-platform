# Fase 07.2 — Consolidación del orquestador sobre fixtures

La unidad de ejecución sigue siendo `CollaborationExecution`, con sus
turnos, publicaciones, leases, checkpoint y contador persistidos. La cola
común conserva dos plazas. Una unidad sin resultado aceptado no habilita a
sus sucesores.

La ordenación de las mutaciones de Blackboard y de la publicación del
Worker comienza con `FOR UPDATE` sobre la tarea. Los controles administrados
fuera del tablero (Workspace, membresía, proyecto, asignación y acceso local)
se comprueban bajo bloqueos de fila antes de publicar. Quien adquiere primero
el bloqueo pertinente y confirma su transacción ordena el resultado: una
publicación válida anterior permanece como evidencia histórica. El lease
sigue siendo una condición independiente de autorización.
Si un OWNER inicia un plan aprobado por otro, se comprueban ambas
membresías para que el inicio no sustituya la autorización de aprobación.

`MODEL_REQUEST_LIMIT` en el primer intento real de Fase 07.1 fue un límite
válido: un trabajo y su primera revisión agotaron los dos prompts aprobados
para la unidad. Una corrección y su nueva revisión necesitan dos reservas
adicionales, además de respetar el máximo de dos rondas semánticas.

La evidencia ya enviada al proveedor no se puede recuperar mediante
revocación. Si no puede confirmarse la interrupción, la sesión queda
asociada a su ejecución para reconciliación.

## Matriz finita

| Ventana | Control representativo | Observación buscada |
|---|---|---|
| A: antes de claim | Membresía y alcance de la unidad | Cero invocaciones y reservas. |
| B: tras claim, antes de enviar | Acceso local | Sesión creada sin prompt; reserva cero y lease liberado o reconciliado. |
| C: generación | Ocho revocaciones de 07.1 | Sesión propia interrumpida, respuesta tardía rechazada. |
| D: respuesta recibida | Consentimiento o relación de delegación | El Worker alcanza la validación de publicación; no se escribe el resultado. |
| E: commit concurrente | Fila de autorización retenida / bloqueo de tarea retenido | Se observa la espera en PostgreSQL; vence quien ordenó primero la transacción. |
| F: lease reemplazado | Token anterior con respuesta válida | No altera la sesión ni el resultado del reemplazo. |
| G: delegación | Relación o receptor revocado | No se ejecuta la unidad hija afectada. |
| H: pausa | Autorización de unidad aún pendiente | Reanudación rechazada, presupuesto y resultado previo preservados. |

## Criterios y resultados

Cada criterio se identifica por tarea y descripción, y su tipo de evidencia,
obligatoriedad y asociación a unidades forman parte del documento aprobado.
La regeneración conserva las definiciones previas; el OWNER puede cambiar
una exigencia en una nueva propuesta. Los criterios de la tarea siguen siendo
obligatorios. El Worker solicita una evaluación estructurada conjunta al
verificador de la unidad, la valida contra el input autorizado y fija el
digest del plan y la publicación en el turno de revisión. El veredicto
general sigue gobernando el protocolo de feedback; los estados individuales
gobiernan la finalización. Las revisiones previas a la corrección se conservan.
Si un criterio se encomienda a varias unidades, debe quedar satisfecho en
todas las unidades asociadas para que su estado agregado sea `SATISFIED`.
Una evaluación ausente permanece pendiente y `NOT_APPLICABLE` exige
justificación y no satisface un requisito obligatorio.

Las observaciones de Project Analyzer cuentan como estáticas. Una propuesta
debe aparecer como tal en una publicación; un requisito de simulación,
prueba automatizada, ejecución o confirmación humana carece de evidencia
suficiente cuando solo hay evidencia estática. En esta fase el orquestador
no ejecuta pruebas de producto ni establece un canal de confirmación humana
de hechos técnicos.

El scheduler y el agregador comparten la detección de unidades elegibles.
La síntesis identifica las causas en el DAG y las propaga solo a los
dependientes. Al quedar sin trabajo disponible, o al drenar una pausa,
persisten el alcance, unidades, resultados aceptados, matriz, conflictos,
presupuesto y reconciliaciones. Se archiva la síntesis anterior cuando
cambia la proyección y se evita duplicarla por llamadas equivalentes. La
síntesis histórica de 07.1 se conserva con su formato original.

Al revalidar una síntesis, un criterio evaluado con un informe sustituido o
con una decisión que ya no es efectiva queda pendiente de reevaluación.
Los resultados previamente aceptados permanecen como registros históricos.
El reemplazo de una versión publicada de agente tampoco retira por sí
mismo el permiso de usar una versión fijada; la deshabilitación de su
asignación sí afecta a la ejecución.

## Interfaces existentes

`GET /api/orchestration` y el panel de tareas exponen la síntesis y su
historial; los controles del OWNER conservan las rutas de aprobación,
inicio, pausa, reanudación y cancelación. Blackboard y PostgreSQL ya
registran orden de publicación, revisiones, turnos, cambios de plan y
checkpoints. Una vista futura como Pixel Office podrá consumir estas
proyecciones con la autorización correspondiente; no se incorpora un bus
de eventos ni una interfaz de Fase 08.
