# Fase 07.1 — Alcance y coordinación sobre fixtures

Para criterios individuales y síntesis de ejecuciones bloqueadas, consulta
[la arquitectura de Fase 07.2](phase-07-2-orchestrator-completion.md).

La propuesta fija el grafo, los informes de proyecto, las publicaciones
requeridas y las versiones del equipo en el documento de `OrchestrationPlan`.
`orchestration-scope.ts` interpreta la intención de la solicitud y recorre
aristas confirmadas y vigentes desde el proyecto objetivo. Conserva los
caminos, el estado de revisión, las referencias de evidencia y los candidatos
fuera de alcance. El informe de impacto se vincula cuando coincide con el
camino y con la versión vigente del grafo.

El objetivo puede indicarse por ID o inferirse cuando el nombre o slug
de un único proyecto activo asociado a la tarea aparece en la solicitud.
Las menciones múltiples dejan el objetivo por resolver por el OWNER.

El OWNER incorpora candidatos mediante `authorizeScope`, vuelve a proponer y
aprueba el digest exacto. Agent Manager aporta asignaciones activas, versiones
publicadas y enlaces de skills verificados contra un TeamManifest fijado por
digest. La materialización de participantes y la aprobación se escriben en
una transacción. `start` exige un consentimiento separado; el receptor
necesita además una compartición explícita para cada evidencia ajena.

El Worker sigue utilizando `CollaborationExecution`, `CollaborationTurn` y la
cola común. El scheduler verifica dependencias antes de reclamar. El runner
recupera publicaciones por ID, aplica audiencia y alcance, revalida las
autorizaciones antes del prompt, durante su ejecución y al publicar, y deja
el contexto y su digest en PostgreSQL. La revisión y la corrección conservan
la identidad de sus autores y el máximo de dos rondas semánticas.

Las solicitudes dirigidas tienen destinos preaprobados y `requestKey` por
turno. Para delegación se verifica también la relación vigente del catálogo.
La coordinación se expresa como **unidad inicial → unidad solicitada →
continuación**; tras completar la unidad inicial no hay un lease de padre que
ocupe un cupo. La continuación recibe el resultado aceptado de la unidad
solicitada. En el caso de red existe además una publicación `ANSWER` dirigida
y correlacionada con `QUESTION`; la respuesta y la aceptación del resultado
son eventos distintos.

La pausa manual comparte el lock de reclamo de la cola y drena la unidad en
curso. El OWNER reanuda el mismo plan y las mismas ejecuciones; los contadores
y las unidades aceptadas se conservan. La pausa de proveedor sigue a nivel de
máquina y la reconciliación utiliza el ID de la sesión propia.

La migración aditiva incorpora `pausedAt` y `synthesis`. La síntesis se escribe
al terminar las ejecuciones y vincula resultados, revisiones, evidencias,
conflictos y criterios. La comprobación por criterio se deriva del veredicto
global del revisor sobre la unidad. Los planes legados conservan su proyección
anterior si carecen de síntesis.

Los límites demostrados, los casos pendientes y los comandos de reproducción
están en el [informe A–AR](../reports/phase-07-1-report.md).
