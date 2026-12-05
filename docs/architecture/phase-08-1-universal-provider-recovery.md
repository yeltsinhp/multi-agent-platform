# Fase 08.1 — Recuperación individual, impacto y uso

## Autorizaciones y estados

La pausa de `LocalMachine` sigue siendo global para el motor de esa máquina.
El operador local la levanta con el procedimiento de Fase 08: diagnóstico,
plazo aplicable, ausencia de sesiones propias sin confirmar y confirmación
explícita. El desbloqueo global no cambia trabajos `BLOCKED` a `PENDING`.

El OWNER usa `POST /api/providers?workspaceId=…` con
`{"action":"recoverWork","executionId":"…"}` para Blackboard y Orchestrator.
El comando conserva la restricción de ejecución sobre PostgreSQL `_test`.
Se bloquea la fila de tarea, se comprueba membresía y se lee el estado del
motor bajo bloqueo compartido. La recuperación actualiza la misma ejecución
y el primer turno no completado. Las solicitudes concurrentes no crean
trabajos y solo se registra un evento de autorización. Los runners vuelven
a validar antes de reservar, enviar y publicar. El evento de recuperación
no garantiza que el trabajo se ejecute si cambian las autorizaciones.

La autorización individual distingue rechazo explícito de proveedor,
resultado incierto y bloqueos ajenos al proveedor. El Worker reconcilia la
sesión propia, retiene la reserva de invocaciones iniciadas y no repite
una respuesta cuyo resultado no se conoce. El límite de dos plazas y el
fencing por lease siguen en la cola existente.

| Situación de colaboración | Transición |
|---|---|
| Pausa detectada antes del envío, con reserva local del turno nativo | El Worker libera la reserva no enviada y devuelve el trabajo a `PENDING`; la pausa global impide reclamarlo. |
| Rechazo explícito 401/429 con sesión detenida | El trabajo queda `BLOCKED`, la reserva se conserva y el OWNER puede autorizar el turno pendiente cuando el operador resuelve el bloqueo. |
| Sesión propia pendiente de reconciliar | El OWNER no puede reencolar. El Worker conserva el identificador hasta confirmar la detención. |
| Lease vencido con sesión interrumpida y sin desenlace verificable | El resultado queda `MODEL_OUTCOME_UNCERTAIN`; el checkpoint y las publicaciones quedan disponibles para consulta. |

Project Analyzer, Ecosystem Analyzer e Impact Analyzer conservan el modelo
resuelto del último intento cuando existe en sus eventos. La recuperación
comprueba el catálogo y lo fija en el evento de autorización; el Worker
rechaza una resolución distinta. Las etapas legadas sin selección
registrada se revalidan por los mecanismos históricos de la familia.

| Familia | Persistencia | Recuperación |
|---|---|---|
| Project Analyzer | Etapas, `modelCheckpoints`, eventos y sesiones por rol; contador del análisis | Servicio existente, mismo análisis; Worker valida inventario, permisos y checkpoints. |
| Ecosystem Analyzer | `kind=GRAPH`, snapshot e input hash, checkpoint por rol | Comando `resume` del ecosistema; Worker reutiliza etapas validadas. |
| Impact Analyzer | `kind=IMPACT`, mismo modelo de análisis, distinto contrato de entrada | Mismo comando; revalida versión del grafo y evidencias. |
| Blackboard | Ejecución, entradas inmutables, checkpoint legado o turnos nativos | Recuperación del OWNER sobre un rechazo del proveedor, conservando publicaciones y autoría. |
| Orchestrator | Ejecución por unidad, DAG, plan aprobado, turnos y síntesis | Recuperación por unidad; el scheduler exige dependencias, ausencia de conflictos y grants vigentes. |

El `GET /api/providers` expone una proyección limitada por Workspace de
familia, etapa, motivo, modelo observado cuando existe, checkpoint
presente, presupuesto y necesidad de reconciliación. La vista evita
exponer cuerpos de checkpoints, identificadores de sesión y tokens de lease.

## Modelos ausentes

El impacto se calcula por máquina y Workspace a partir del catálogo
observado, ubicaciones verificadas, asignaciones activas, versiones
publicadas, participantes y manifiestos fijados, documentos de plan y turnos.
La preferencia descriptiva no cambia la selección. Para un turno recuperado
se conserva el modelo resuelto y el Worker vuelve a resolverlo explícitamente.
El resultado efectivo histórico no se reescribe.

Una observación vencida, inaccesible, vacía o conocida como truncada no
demuestra desaparición. El catálogo valida modelos habilitados y no
obsoletos. Los registros afectados distinguen modelo explícito, heredado
y snapshot de turno. La asociación de planes sin máquina se muestra como
impacto en ubicaciones verificadas, no como promesa de que correrán allí.
Para cambiar la configuración material se usan versiones y aprobaciones
existentes, nunca un reemplazo automático.

## Métricas

El contador canónico es `modelRequestCount` por ejecución física. El periodo
agrupa por fecha de creación del trabajo, y el estado mostrado es el vigente.
Las vistas de turnos, respuestas observadas y autorizaciones no se suman a
las reservas. Las respuestas de análisis con modelo efectivo se deduplican
por trabajo, sesión y etapa. Un turno sin modelo efectivo se distingue de
uno que lo confirmó. El panel no deduce cuota, tokens, costes ni intentos
internos de los contadores. Se conserva compatibilidad con datos históricos
que no distinguían todos los resultados de intentos por separado.

El panel se mantiene en `/dashboard/settings/ai`. La API y los eventos
persistidos quedan disponibles para futuras vistas, sin iniciar Fase 09.
Los repositorios reales conservan las restricciones de sandbox, TOCTOU,
reparse points no certificados y falta de aislamiento completo del SO.
