# Fase 07 — Orquestador híbrido sobre fixtures

Esta página conserva el diseño aprobado de Fase 07. Las ampliaciones de
Fase 07.1 se describen en [Alcance y coordinación sobre fixtures](phase-07-1-fixture-orchestration.md).
Los criterios individuales y la síntesis por quiescencia se describen en
[Fase 07.2](phase-07-2-orchestrator-completion.md).

## Planificación y autorización

El planificador vive en `apps/web/lib/server/orchestration.ts`, junto a
los servicios de colaboración. La selección es determinista: consume
informes vigentes de los proyectos incluidos en la tarea y clasifica
la intención con etiquetas abiertas. Prioriza afinidad textual entre
la solicitud y un especialista publicado entre los participantes
incorporados por OWNER; la revisión se asigna a un verificador
independiente del mismo proyecto. Los proyectos fuera del alcance
se muestran como exclusiones, sin incorporarlos por pertenencia al
ecosistema. Un equipo o un informe faltante queda explícito.

`orchestration-plan.ts` define el documento, sus unidades y los controles
de referencias, ciclos, presupuesto, independencia y delegación. Se
puede editar mediante una nueva versión; la aprobación se vincula al ID
y digest, y PostgreSQL impide mutar el documento. El plan no abre sesiones.
El arranque verifica la versión vigente, OWNER, consentimiento, máquina,
opt-in operativo y `_test`. Crea un ancla en Blackboard y trabajos por
unidad. El snapshot de unidad fija evidencias y objetivos; los digests del
plan fijan los snapshots de participantes, que contienen manifiesto, versión,
skills y permisos. No se admite shell ni delegación nativa.

## Ejecución

Cada unidad es un `CollaborationExecution` existente con turnos nativos;
no hay plaza del plan padre. Bajo el candado 30303, la cola existente
reclama unidades pendientes cuyas dependencias terminaron correctamente
y cuyas claves de decisión no están bloqueadas. La misma capacidad de
dos incluye proyectos, ecosistemas, impacto y colaboración. Para
ejecutar dos unidades se necesita capacidad en dos loops de Worker.
El validador permite relaciones de delegación fijadas, máximo dos
saltos; son unidades del plan, no nuevas sesiones creadas por un agente.
La comunicación usa las publicaciones y revisiones existentes; no se
gestionan conversaciones abiertas que encolen nuevas unidades.

Los estados de plan y de trabajo son separados. `READY_FOR_APPROVAL`
permite `APPROVED` o `REJECTED`; `INVALID` se revisa mediante nueva
versión. El estado mostrado de ejecución se deriva de sus trabajos.
Un resultado con revisión obligatoria solo se consolida si el
verificador aprobó su publicación exacta. El consumidor recibe resultados
de dependencias por ContextBuilder; transmitir evidencia ajena exige sus
autorizaciones explícitas. Se conservan límites de 12 mensajes, 1.200
caracteres por mensaje y 12.000 para la solicitud; el timeout es 65 s por
prompt. Cada unidad tiene un tope fijo cuya suma no supera el presupuesto
aprobado. Una corrección usa el presupuesto remanente, con máximo dos rondas.

## Fencing, proveedor y recuperación

Se reutilizan renovación y reclamación por lease, compilación de agentes
y skills, herramientas denegadas, ModelResolver, reserva de prompt, watcher
de permisos y publicación/checkpoint en una transacción. El worker vuelve
a consultar dependencias, conflictos y pins antes de reservar y publicar.
Si queda una sesión activa tras pérdida del lease, se solicita detener
la sesión propia y confirmar inactividad. Una unidad con una reserva
incierta se bloquea tras reconciliar, sin reintentar automáticamente.
Nunca se deshacen datos ya transmitidos. Un 401/429 conserva la pausa y
Retry-After de la máquina; los trabajos nuevos sin autorización no inician.

`/api/orchestration` y la pantalla de tarea presentan estado, grafo
React Flow y resultados aceptados. MEMBER consulta; OWNER propone,
revisa y administra. No hay pausa voluntaria, reanudación desde la UI
ni una máquina de estados nueva para sesiones.

## Evolución

Los IDs de plan/unidad/turno, transiciones persistidas, timestamps y
autores permiten construir una proyección posterior de Pixel Office.
No se simula actividad. La pausa de máquina y la atribución de modelo
son puntos de integración para Fase 08; no hay rotación de cuentas.
Para Fase 09 quedan las referencias a proyecto, evidencia y permisos:
no constituyen autorización para leer repositorios reales ni ejecutar
cambios. Véase [el informe](../reports/phase-07-report.md) para los
recorridos probados y las limitaciones.
