# Fase 06.1 — Feedback, conflictos y turnos del Blackboard

La [Fase 06.2](phase-06-2-multiproject-blackboard.md) amplía el alcance,
versiona conjuntos de conflicto y unifica el contrato de lectura.

## Revisión por versión

`CollaborationReview` identifica original, tarea y ronda. El motivo,
veredicto, errores, aspectos que preservar y criterios se almacenan como
publicación inmutable `REVIEW_RESULT`. Un turno `CORRECT` representa la
solicitud de corrección asignada al participante fijado. El mensaje
corregido enlaza original y feedback, explica los cambios y conserva la
referencia de evidencia. Su revisión usa el nuevo ID como entrada.

Un error estructural (por ejemplo, `verdict: null` o `changes` como lista)
impide publicar y no avanza la ronda. `CHANGES_REQUESTED` o `REJECTED`
con observaciones y criterios concretos puede abrir una ronda semántica.
Tras dos rondas sin aceptación la revisión queda `REJECTED`. Un contexto
insuficiente o el agotamiento de presupuesto bloquea el trabajo pendiente.
No hay reintento automático por formato. La recuperación controlada del
probe conserva un registro del intento anterior en el artefacto.

## Decisión y conflicto

Una decisión estructurada lleva `scopeKey` y `option`. El primer OWNER que
autoriza una opción exclusiva crea un puntero efectivo; alternativas
`PROPOSAL` no lo cambian. Dos decisiones diferentes para la misma clave
registran un conflicto bajo candado de fila de tarea. El par canónico y
una restricción única deduplican el mismo caso. Alternativas y versiones
anteriores siguen en el Blackboard. OWNER también puede registrar
manualmente incompatibilidades con el mismo registro.

Un verificador independiente puede evaluar el par, referenciar evidencia
y recomendar una alternativa o declarar insuficiencia. Estados:
`OPEN → RESOLUTION_PROPOSED → RESOLVED`; rechazo devuelve a `OPEN`,
y evidencia insuficiente deja `BLOCKED`. La propuesta fija la decisión
efectiva que vio; si cambió, no se puede aprobar. OWNER revalida y escribe
una decisión nueva que referencia recomendación, candidato y opción
sustituida. El puntero y el cierre cambian juntos. Un conflicto pendiente
bloquea revisiones que dependan de esa clave y la finalización que use esa
decisión. Una actividad sin esa dependencia puede continuar.

## Turnos, lease y recuperación

`CollaborationTurn` conserva identidad, dependencia, participante con
snapshot versionado, ronda, intento, sesión, modelo, contexto, digest y
resultado. El propósito viene del tipo de turno y del objetivo fijo de la
tarea. Los turnos se representan con estos cambios:

| Desde | Hasta | Condición |
|---|---|---|
| `PENDING` | `RUNNING` | Dependencia `COMPLETED`, autorización y presupuesto válidos; reserva con el lease actual. |
| `RUNNING` | `COMPLETED` | Respuesta y referencias válidas; publica junto con el siguiente turno y checkpoint. |
| `PENDING` / `RUNNING` | `BLOCKED` | Política, contexto, presupuesto, respuesta inválida o interrupción sin confirmar. |
| `PENDING` / `RUNNING` | `CANCELLED` | Cancelación y sesión inactiva o sin sesión. |
| `RUNNING` / `BLOCKED` | `PENDING` | Reclamación de una sesión propia, inactividad confirmada y nueva validación; recuperación explícita del error de formato en el CLI del probe. |

El lease pertenece a la cola existente; el turno registra su token
durante ejecución. PostgreSQL conserva un máximo global de dos
ejecuciones activas y cuenta sesiones pendientes de reconciliar. Cada
ejecución procesa un turno por vez; no hay nuevo scheduler. Los checkpoints
de Fase 06 permanecen legibles con su formato histórico, y los probes
secuencial y en red conservan su runner y su evidencia.

## Revocación y contexto

Antes de reservar, durante el prompt y al publicar se validan estado de
Workspace, tarea y proyecto, membresía, consentimiento, acceso local,
asignación activa, retiro, versión histórica publicada, manifiesto y
permisos efectivos vacíos. Publicar y cambiar de estado exige el lease
vigente y candados de PostgreSQL sobre las filas que otorgan autorización.
En caso de revocación el Worker abandona la espera, pide interrupción solo
de la sesión propia con `stopOwnedSession`, e ignora la respuesta tardía.
Si no acredita inactividad, retiene la sesión para reconciliarla. La
revocación no retira datos ya recibidos por el proveedor.

ContextBuilder mantiene política separada de los datos y límites de 12
mensajes, 1.200 caracteres por mensaje y 12.000 de contexto. Una referencia
crítica inaccesible o demasiado extensa se rechaza en vez de truncarse.
El probe solo transmite publicaciones compartidas y observaciones
sintéticas persistidas y verificadas por digest, en una tarea de un
proyecto. Abre sesiones con herramientas denegadas y usa ModelResolver.
La UI muestra historial y resoluciones; el alta de ejecuciones de
verificación de Fase 06.1 es interna y exige una base `_test`.

## Interfaces y límites

Las futuras extensiones pueden reutilizar `CollaborationTurn`,
`CollaborationReview`, `CollaborationConflict`, el puntero efectivo y las
validaciones de contexto. Queda por definir el encolado general, la
revisión de evidencia en múltiples proyectos y el registro persistente
de cada intento técnico separado del estado actual del turno. No hay
ejecución productiva. Continúan las restricciones de Windows sobre
TOCTOU, reparse points y aislamiento del sistema operativo. Véase el
[informe A–AO](../reports/phase-06-1-report.md).
