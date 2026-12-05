# Fase 06 — Blackboard y protocolo de colaboración

Esta página describe la base previa. Véase
[Fase 06.1](phase-06-1-feedback-conflict-resolution.md) para la ampliación
de revisiones, conflictos, turnos y autorización durante un prompt.
La [Fase 06.2](phase-06-2-multiproject-blackboard.md) proyecta los checkpoints
históricos sin modificarlos y amplía el flujo nuevo a varios proyectos.

El tablero general es PostgreSQL por tarea. Los Blackboards del POC, de
proyecto y de ecosistema conservan sus contratos. La integración es por
referencias validadas; el Worker existente reclama los probes de colaboración
bajo el mismo candado y presupuesto de plazas de PostgreSQL.

## Datos e identidad

`CollaborationTask` registra un objetivo y criterios fijos, patrón, proyectos
opcionales y ecosistema opcional. `CollaborationProject` delimita las
asociaciones. `CollaborationBoard` asigna identidad estable y revisión
monótona; archivar o cancelar no borra mensajes. `CollaborationParticipant`
fija una asignación del proyecto y un `TeamManifest`, incluyendo versión
publicada, pins de skills, modelo solicitado y delegaciones declaradas.
Las claves compuestas aíslan Workspace, tarea, proyecto y tablero.

`CollaborationEntry` conserva esquema, identidad establecida por servidor,
tipo, contenido, evidencia, secuencia, clave idempotente, correlación,
referencia causal, fecha y, cuando aplica, ejecución, participante y sesión.
`CollaborationRecipient` aplica la audiencia dirigida. MEMBER solo recibe
entradas SHARED; OWNER audita todo. Una respuesta no puede ampliar la
audiencia del padre. La identidad de agente proviene del turno del Worker;
el API de publicación no admite campos de sesión, identidad ni procedencia.

La secuencia se asigna bajo candado de fila de tarea; la unicidad de
`(boardId, sequence)` y `(boardId, authorId, requestKey)` protege repetición
concurrente. Una repetición con cuerpo distinto se rechaza. Un trigger
impide actualizar las entradas desde SQL. Los digests sirven para cotejar
consistencia, no constituyen un registro firmado.

## Contratos y coordinación

Los payloads son contratos Zod estrictos. Hallazgos pueden indicar
observación, inferencia, supuesto o limitación. Referencias de evidencia
individual resuelven IDs del informe vigente de los proyectos asociados.
La referencia de ecosistema exige su pertenencia y revisión de grafo
compatible. La publicación de decisión es humana. Completar exige acción
OWNER en estado IN_REVIEW y decisión propia enlazada a un FINAL_RESULT.
El veredicto técnico no cambia la tarea. Una corrección es una entrada nueva;
las solicitudes humanas tienen límite de dos por correlación.

Patrones: SEQUENTIAL ordena dependencias sin ciclos; HIERARCHICAL valida
aristas autorizadas y hasta dos saltos; PARALLEL no admite dependencias de
turno y las publicaciones pueden llegar concurrentemente; NETWORK permite
ciclos de comunicación y no inicia delegaciones. Solo secuencial y red
tienen un runner real fijo de tres turnos, sin planificación abierta.

Estados de tarea: DRAFT → READY → IN_REVIEW → COMPLETED. BLOQUEADA o CANCELADA
son transiciones explícitas permitidas por el servicio; ARCHIVED cierra la
edición. El Blackboard conserva campos propios de cierre. La ejecución
usa PENDING/RUNNING/COMPLETED/FAILED/BLOCKED/CANCELLED y checkpoints de turnos
aceptados. Los turnos de este runner se representan por posiciones fijas y
checkpoints, sin tabla de planificación general.

## Contexto y Worker

`buildCollaborationContext` separa política, objetivo, criterios y
responsabilidades del texto de publicaciones. Filtra destinatario y proyecto,
prioriza dependencias explícitas y decisiones, sigue referencias hasta dos
niveles y limita a 12 publicaciones, 1.200 caracteres por mensaje, 12.000 de
contexto y 100 entradas recientes. Guarda IDs, secuencias y digest; no
estima consumo exacto de tokens. Workspace/ecosistema/proyecto se representan
por entidades existentes, sin herencia ni copia automática de informes.

`CollaborationExecution` guarda consentimiento, snapshot fijo, propietario,
máquina, lease, sesión activa, reservas y checkpoint. Cada paso aceptado
persiste entrada y checkpoint en la misma transacción. El runner valida
estado, membresía OWNER, grant de fixture, disponibilidad de máquina,
versión publicada, pins y vigencia de evidencia. Un lease anterior no
publica. Cancelar conserva el tablero; una interrupción no confirmada
mantiene la sesión como reserva pendiente de reconciliar. Reutiliza la
interrupción acotada de 03.3. Un 401/429 pausa la máquina y conserva
Retry-After sin acortarlo. La validación final revalida permisos en la
transacción serializable antes de publicar.

`claimNextWorkerAnalysis` cuenta todas las familias de trabajo y sesiones
pendientes bajo el candado `30303`. Máximo dos trabajos activos, un turno a
la vez por job, cero hijos en los probes de Fase 06; no equivale a dos
solicitudes internas del proveedor. La ventana por prompt se limita a 65 s,
cuatro reservas por ejecución y ocho en la validación de fase. OpenCode
resuelve modelos mediante ModelResolver. Las sesiones fijan el modelo y
deniegan todas las herramientas; no usan PostgreSQL. Las skills se fijan en
el snapshot pero el probe no activa skills. Los registros reales quedaron
en `_test`; solo el CLI controlado puede crearlos en el alcance del probe.

## Interfaces futuras

Fase 07 puede construir sobre `taskInput`, `publication`,
`validateTurnDependencies`, `buildCollaborationContext`, manifiestos
versionados y reclamación con lease. Sigue pendiente separar y generalizar
la publicación de resultados desde coordinadores de confianza, registrar
turnos pendientes individualmente, resolver conflictos de decisiones y
generalizar ciclos de corrección e integración semántica. Los probes son
concretos y no constituyen un planificador.

Se conserva el bloqueo de repositorios reales: TOCTOU, reparse points,
EPERM y falta de aislamiento completo del SO. No se añadió RLS ni se
amplió el lector de fixtures. Véase [informe](../reports/phase-06-report.md).
