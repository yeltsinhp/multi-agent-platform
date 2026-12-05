# Fase 07 — Orquestador híbrido multiagente

### A. Resumen ejecutivo

**PARCIAL sobre fixtures.** Se entregaron planificación determinista,
aprobación versionada, grafo, scheduler integrado, ejecución y revisión
persistidas y una interfaz de planes. Ambos probes de ejecución real
terminaron `COMPLETED`. Quedan brechas en el uso del grafo de ecosistemas
por el Planner, preparación automática de equipos y varios recorridos
de prueba y gestión operativa. Fase 08 no iniciada.

### B. Estado inicial y regresión

Los cuatro verificadores anteriores confirmaron 28 artefactos. La
validación inicial confirmó Docker, 12 migraciones, 126 pruebas unitarias
(una omitida por EPERM), 76 integraciones, typecheck y ESLint. El build
inicial alcanzó código recién editado antes de regenerar Prisma y falló;
HTTP y Chromium de esa corrida no se ejecutaron. La regresión fresca
posterior se registra en BB.

### C. Stack y versiones

Node 24.14.0, npm 11.9.0, TypeScript 5.9.3, Next.js 16.4.6, React 19.3.1,
PostgreSQL 18.6, Prisma 7.10.1, Better Auth 1.7.29, Zod 4.6.7, SDK OpenCode
2.4.3, React Flow 13.0.3, Vitest 4.1.12 y Playwright 1.65.2. Se conserva
npm Workspaces y no se añadieron dependencias.

### D. Arquitectura resultante

[Diseño](../architecture/phase-07-hybrid-orchestrator.md).
Servicios de planificación junto al Blackboard, contrato puro de unidades,
selector integrado con asignaciones, scheduler bajo el candado existente y
reutilización de turnos, sesiones, checkpoints y revisiones. Sin nueva cola.

### E. Registro de solicitudes

La tarea existente fija objetivo, criterios, restricciones y alcance.
La solicitud de plan añade descripción, estrategia, prioridad y presupuesto.
Para ejecutar se exige consentimiento separado y máquina registrada.

### F. Task Planner

Producción determinista desde solicitud, referencias vigentes y equipo
incorporado. Construye unidades por proyecto con informes y roles disponibles;
registra incertidumbres. No usa prompts de planificación. No elige por
tecnología fija ni crea especialistas.

### G. Clasificación de tareas

Etiquetas abiertas para intención de análisis, impacto, contratos, pruebas y
arquitectura; no habilitan escrituras. La clasificación semántica exhaustiva
de solicitudes ambiguas no está implementada.

### H. Integración con Project Analyzer

Consume IDs/digests del último informe vigente por proyecto y extractos
sanitizados en ejecución. No vuelve a escanear. La clasificación no pondera
todavía todos los módulos, recomendaciones ni hallazgos del informe.

### I. Integración con Ecosystem Analyzer

Consulta nodos del ecosistema de la tarea para mostrar proyectos excluidos.
No deriva aún alcance recomendado de rutas directas/transitivas ni integra
informes de impacto como entradas del Planner de Fase 07.

### J. Agent Selector

Filtra participantes incorporados por alcance de proyecto, asignación,
publicación, versión, skills y manifiesto; ordena autores por coincidencia
de términos de la solicitud con el contenido de su versión. Solo selecciona
los autores y revisores necesarios. Requiere incorporación previa a la tarea;
no descubre agentes que todavía no son participantes.

### K. Selección de skills

Comprueba pins asignados y publicados, revalida links y compila los artefactos
locales mediante el compilador aprobado. La herramienta skill permanece
denegada y los equipos de ambos probes no tenían skills asignadas.

### L. Patrones de orquestación

`SEQUENTIAL`, `PARALLEL`, `HIERARCHICAL`, `NETWORK` y `HYBRID` se
representan en el documento. Se validan precedencia, delegación autorizada
y DAG. El generador automático usa raíces independientes o cadena; un
OWNER puede proponer aristas explícitas en una nueva versión. No hay
conversaciones que amplíen el plan en ejecución.

### M. Planes y versionado

`OrchestrationPlan` conserva versión, estado, documento, digest, autor y
aprobación. Único por tarea/versión. Un trigger impide cambiar documento o
aprobación después de aprobada. Editar añade versión.

### N. Unidades de trabajo

IDs estables en el documento con proyecto, participante, objetivo, entradas,
dependencias, presupuesto y revisión. Una unidad se materializa como un
trabajo existente de colaboración; puede tener varios turnos.

### O. Grafo de ejecución

Aristas de requisito previo a consumidor, separadas del grafo de
ecosistema. Se detectan ciclos, referencias inexistentes y duplicados.
La vista no altera el documento al mover o seleccionar nodos.

### P. Plan Validator

Valida geometría del plan, presupuesto, independencia, snapshots de
participantes, evidencia vigente y autorización de evidencias cruzadas.
ModelResolver vuelve a validar el catálogo al ejecutar; la aprobación no
hace preflight de disponibilidad remota.

### Q. Aprobación humana

OWNER aprueba o rechaza únicamente la última versión revisable por ID y
digest. Un digest falso o una versión antigua devuelve conflicto.
Los actores reales de los probes fueron OWNER sintéticos de testing.

### R. Snapshots

El documento firma los snapshots de participantes por digest y fija las
referencias autorizadas de cada unidad. OpenCode se resuelve en cada
turno; no se hardcodea el modelo en el dominio.

### S. Scheduler

La cola reclama trabajos listos mediante lectura de dependencias y claves
de decisión; la prioridad ordena candidatos de orquestación. No replanifica
un fallo ni encola trabajo desde instrucciones de un agente.

### T. Concurrencia global

Una unidad reclamada ocupa una plaza de `CollaborationExecution`. El plan
padre no ocupa plaza. El candado PostgreSQL 30303 conserva dos plazas
totales con las demás familias. Dos loops pueden tomar unidades distintas.

### U. Leases

30 s y renovación por propietario. Fencing antes de publicar. El resultado
y checkpoint del turno se aceptan juntos; no hay promesa de invocación
exactamente una vez frente al proveedor.

### V. Integración OpenCode

Se reutilizan adaptador, compilador y ModelResolver. Se registra el modelo
efectivo y se contrasta sesión/respuesta. Confinamiento a sandbox y todas
las herramientas denegadas.

### W. ContextBuilder

Política separada de datos y selección de evidencia, dependencia y
publicación revisada. 12 mensajes, 1.200 caracteres por mensaje, 12.000
por solicitud; fallo cerrado si no cabe un mensaje indispensable.

### X. Blackboard

Ancla `PLAN`, resultados `FINDING`, revisiones `REVIEW_RESULT` y correcciones
ligadas por referencias. No se crean publicaciones desde texto libre
para conceder permisos o ampliar el plan.

### Y. Delegación

El validador comprueba el manifiesto, proyecto, arista padre-hijo y hasta
dos saltos. Prueba de reglas determinista; no se observó una delegación
coordinada nueva end-to-end ni se abrió una sesión hija.

### Z. Comunicación en red

Las dependencias transfieren publicaciones exactas y las revisiones
transfieren feedback por Blackboard. La declaración de patrón NETWORK
no equivale a una conversación autónoma ni a un protocolo de aclaración
replanificable.

### AA. Feedback

Ciclo reutilizado de Fase 06.1, máximo dos rondas si hay presupuesto.
Veredicto faltante o salida inválida se distingue de un desacuerdo
semántico. Los probes de esta fase aprobaron sin correcciones.

### AB. Conflictos

El scheduler excluye unidades que dependen de una clave pendiente; el
runner revalida la clave al publicar. Se conserva la autorización humana
de conflictos de Fase 06. La salida `WORK` del runner no publica
decisiones estructuradas ni detecta incompatibilidades a partir de texto
libre; el bloqueo consume los conflictos ya registrados en el tablero.

### AC. Verificación independiente

El verificador tiene otro participante y recibe el ID exacto de la
publicación. Una revisión obligatoria sin aprobación deja la unidad
bloqueada y la excluye de resultados aceptados.

### AD. Consolidación de resultados

Proyección determinista de resultados y verificaciones de unidades
completadas; referencias enlazables al Blackboard. No genera un
informe técnico final autónomo ni aplica propuestas.

### AE. Máquina de estados

Plan: `INVALID`, `READY_FOR_APPROVAL`, `APPROVED`, `REJECTED`.
Unidad y turno usan los estados de colaboración previos. La vista del
plan deriva su estado operativo y motivos de dependencia o conflicto.

### AF. Presupuesto

Asignación fija por unidad con suma validada. Reserva persistida antes
del prompt, que no se reinicia con el lease. Límite por prompt 65 s,
sin estimación de tokens. No existe ampliación en caliente del plan.

### AG. Recuperación

Reclamación existente y turnos aceptados preservados. Sesión activa
incierta se reconcilia como propia y se bloquea antes de reintentar.
Se simuló un lease vencido con respuesta tardía: quedó un solo prompt
reservado, la sesión propia se interrumpió, el turno y la unidad
quedaron bloqueados y no se publicó el resultado. La matriz de
recuperación de Fase 07 no se ejecutó completa.

### AH. Cancelación

OWNER cancela unidades pendientes y señala las activas; estas reutilizan
interrupción y fencing de colaboración. Prueba específica de cancelación
pendiente con cero reservas. No se repitió la interrupción real aprobada.

### AI. Revocación

Se reutilizan verificaciones y candados de tarea, membresía, proyecto,
asignación, consentimiento, evidencia y permisos. Se revalida el plan al
aceptar. No se reejercitó toda la matriz de revocaciones sobre orquestación.

### AJ. Manejo del proveedor

El Worker conserva 401/429 y Retry-After y excluye nuevos trabajos
de orquestación al pausar la máquina. No hubo errores de ese tipo en
los probes de Fase 07 ni rotación de cuenta.

### AK. Interfaz

Sección de planificación en el detalle de tareas: solicitud, estrategia,
presupuesto, revisión de unidades y edición por nueva versión.

### AL. Visualización

React Flow muestra nodos y aristas del plan, selección y estado. La vista
se apoya en filas, sin actividad ficticia.

### AM. Centro de ejecución

La pantalla existente muestra plan, estado, unidades y resultados. Puede
iniciar en `_test` con opt-in, máquina y consentimiento; cancelar e
inspeccionar historial. No hay pausa voluntaria ni reanudación manual en UI.

### AN. Autorización

OWNER muta bajo membresía y scope de tarea; MEMBER consulta. El API usa
Zod estricto y verifica pertenencia, digest y rol. El inicio requiere
`MAP_ORCHESTRATION_FIXTURES=1` y `_test`.

### AO. Persistencia y migraciones

Migración aditiva `20261204180000_orchestration_plans`. Se reutilizan
`CollaborationExecution`, sus leases y `CollaborationTurn`. El índice
clásico de tablero único sigue aplicando a colaboraciones sin plan.

### AP. Fixtures

Catálogo productor (`eco-a-core`), consumidor (`eco-a-client`) y
biblioteca independiente (`eco-b-shared`). Observaciones sintéticas
persistidas de formatos; no se ejecutó código de los fixtures.

### AQ. Probe multiproyecto real

Solicitud: «Identificar el impacto del cambio de representación y
contrastar las restricciones del productor y del consumidor».
Plan `cmx9975n8001e5gw3zm997ccj`, estrategia HYBRID, cuatro reservas.
Versión 1, digest `14b7015e08abcd17e420ead4c41717605919cf99079c013a95304ab4b2e4123f`.
Se generaron dos raíces porque había dos proyectos autorizados con
evidencia propia y revisores. El fixture de este probe contiene solo
productor y consumidor; el plan no registró exclusiones. No acredita
selección frente a un adaptador o sistema externo presente pero
innecesario. La evaluación se limitó a los informes de los dos proyectos.

```text
unit-1 productor: FINDING → REVIEW_RESULT (APPROVED)
unit-2 consumidor: FINDING → REVIEW_RESULT (APPROVED)
Sin arista entre unit-1 y unit-2; los turnos iniciales se solaparon.
```

El productor documentó la pérdida de ceros y códigos alfanuméricos al
convertir a número. El consumidor registró una expectativa de texto
y no afirmó incompatibilidad en runtime. Cada verificador recibió
del Blackboard el hallazgo exacto de su unidad.

### AR. Probe de proyecto independiente real

Solicitud: «Identificar qué garantiza el formato de la biblioteca
sobre el orden y qué evidencia faltaría para validarlo».
Plan `cmx997kou002k5gw33sf61wnf`, SEQUENTIAL y dos reservas.
Versión 1, digest `46fee8708dd51dad4c32a8b7661cbc43d4023301808e193dfd8f5b98de103ec0`.
Una sola unidad, autor y revisor de la biblioteca. El resultado distinguió
la expectativa declarada de una garantía no demostrada.

```text
unit-1 biblioteca: FINDING → REVIEW_RESULT (APPROVED)
```

### AS. Evidencia de paralelismo

Los dos prompts WORK del escenario multiproyecto tuvieron un intervalo
común `[1796405076501, 1796405082272]` de reloj Unix en ms (5.771 ms).
En UTC: `2026-12-04T17:24:36.501Z` a `2026-12-04T17:24:42.272Z`.
Es solapamiento observado de llamadas propias al adaptador, no una
medida de concurrencia interna del proveedor. El relevo entre **unidades**
distintas se comprobó aparte mediante motor simulado.

### AT. Validación jerárquica y en red

Cobertura determinista de aristas y límite de ciclos. Se conserva la
evidencia de delegación Fase 05 y la comunicación Fases 06/06.1. No se
repitieron ni se contabilizaron como delegaciones nuevas.

### AU. Sesiones y modelos

| Unidad | Autor, sesión | Verificador, sesión |
|---|---|---|
| Productor | `fixture-contract-author` · `ses_dbde9de8dffeS9MPsvJTCZpn6e` | `fixture-contract-reviewer` · `ses_dbde9c13cffe54mr7qiVsyUjh2` |
| Consumidor | `fixture-project-specialist-1` · `ses_dbde9de8effeSZgblTKKXJoKGw` | `fixture-project-specialist-2` · `ses_dbde9c236ffeFf62oFiJyPIAGt` |
| Biblioteca | `fixture-contract-author` · `ses_dbde9993effeeyd0lAEqznHOcY` | `fixture-contract-reviewer` · `ses_dbde97eecffeK0dXjKeNEeXTgr` |

Seis llamadas reportaron `openai/gpt-6.2-sol` efectivo. Los equipos
eran publicados y versionados, sin skills asignadas.

### AV. Presupuesto de probes

6/12 invocaciones propias, cero de planificación, máximo dos activas,
duración conjunta 35,854 s; seis lecturas de retries devolvieron cero.
Los seis contextos propios contienen un mensaje de usuario por sesión
y ninguna llamada a herramientas: cero delegaciones observadas. No es
una medida de solicitudes internas. La consulta fue de solo lectura
y no generó prompts.

### AW. Pruebas unitarias

Validación de ciclos, dependencias inexistentes, delegación autorizada
y disponibilidad selectiva ante conflicto.

### AX. Pruebas de integración

PostgreSQL `_test`: revisión independiente y consolidación, dos claims
concurrentes sin duplicación y un tercer trabajo elegible que solo se
reclama al liberarse capacidad. Rechazo de presupuesto, cancelación
pendiente, transferencia entre unidades dependientes y reconciliación
sin duplicar el prompt.

### AY. Pruebas HTTP

Consulta MEMBER y controles de mutación, digest y Workspace. La
cobertura de ejecución completa se realiza en integración, no vía HTTP.

### AZ. Pruebas Playwright

Se extendió el recorrido de OWNER para proponer, ver el grafo y aprobar.
El navegador no ejecuta IA.

### BA. Seguridad

No se amplió acceso a repositorios reales. Sandbox, consentimiento,
grants y herramientas denegadas. Persisten TOCTOU, reparse points,
EPERM y falta de aislamiento completo del SO.

### BB. Typecheck, ESLint y Build

Resultados de la regresión final en BF.

### BC. Auditoría

`npm audit --json`: código 1 en 3,335 s. Tres altas en
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`,
[GHSA-7589-6fvf-x4pw / CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw).
Effect 3.22.1 corrige el aviso. Prisma 7.10.1 sigue siendo la versión
más reciente de la rama 7 consultada. No se validó corrección compatible,
ni se aplicó el downgrade sugerido a Prisma 6.12.0. Excepción local.

### BD. Archivos modificados

`apps/web/lib/server/orchestration*.ts`, `apps/web/app/api/orchestration`,
detalle de tareas y dashboard; `apps/worker/src/orchestration-scheduler.ts`,
cola y runner de colaboración; schema, migración, pruebas y scripts.

### BE. Artefactos

`artifacts/phase-07-*.json`: `plan-generation`, `agent-selection`,
`plan-validation`, `plan-approval`, `scheduler-validation`,
`multiproject-orchestration`, `single-project-orchestration`,
`real-parallel-execution`, `blackboard-integration`,
`recovery-cancellation`, `security-validation` y `prompt-budget`.
Los resultados simulados y reales llevan procedencia separada.

### BF. Comandos de reproducción

```powershell
docker compose up -d --wait
npm run db:check:test
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run typecheck
npm run lint
npm test
$env:MAP_EXPORT_ORCHESTRATION_EVIDENCE='1'
npm run test:integration
Remove-Item Env:MAP_EXPORT_ORCHESTRATION_EVIDENCE
npm run build
npm run test:http
npm run test:e2e
npm exec -- tsx scripts/phase-06/verify-evidence.ts
npm exec -- tsx scripts/phase-06-1/verify-evidence.ts
npm exec -- tsx scripts/phase-06-2/verify-evidence.ts
npm exec -- tsx scripts/phase-06-3/verify-evidence.ts
npm exec -- tsx scripts/phase-07/verify-evidence.ts
npm audit --json
git diff --check
```

El CLI `scripts/phase-07/probe.ts --confirm` exige opt-in y reserva
exclusiva por archivo, para evitar repetir llamadas accidentalmente.
El verificador acepta `--observe-owned-sessions` para reconsultar, sin
generación, solo las sesiones del probe registradas en los artefactos.

| Validación fresca | Código | Duración |
|---|---:|---:|
| Docker Compose con healthchecks | 0 | 0,719 s |
| `db:check:test` / `db:generate` | 0 / 0 | 0,991 / 2,034 s |
| `db:migrate` / `db:migrate:test` | 0 / 0 | 1,610 / 1,814 s; 13 migraciones en ambas bases |
| Typecheck / ESLint | 0 / 0 | 13,215 / 4,648 s |
| Unitarias: 129 aprobadas, 1 omitida por `EPERM` | 0 | 1,378 s |
| Integración: 80 aprobadas | 0 | 104,169 s |
| Build | 0 | 7,578 s |
| HTTP: 17 aprobadas | 0 | 11,716 s |
| Playwright: 6 aprobadas | 0 | 30,897 s |
| Evidencias 06 / 06.1 / 06.2 / 06.3 / 07 | 0 / 0 / 0 / 0 / 0 | 0,855 / 0,781 / 0,773 / 0,780 / 0,875 s |
| `git diff --check` | 0 | 0,054 s |
| `npm audit --json` | 1 | 3,335 s |

Se verificaron los 28 artefactos anteriores y 12 nuevos. El build final,
HTTP y navegador se ejecutaron en serie después de la integración.
Persiste el aviso de deprecación de `pg` sobre consultas solapadas.

### BG. Problemas encontrados

Se corrigió el tipado de errores del servicio y se regeneró el cliente
para el esquema nuevo. En HTTP, el fixture multiproyecto había elegido
al primer verificador sin comprobar su proyecto; se cambió a selección
explícita por proyecto. Al solapar una corrida focalizada con la
regresión, ambas compartieron `_test` y su capacidad global, causando
un claim faltante y un conflicto de serialización en el fixture. Las
corridas frescas se ejecutaron de forma secuencial. `npm ls` falló
internamente; se consultó `package-lock.json` para versiones. Los
probes no registraron bloqueos de proveedor. La prueba de reconciliación
detectó que el turno quedaba `PENDING` pese a bloquearse la ejecución;
se conservó la identidad del turno recuperado y el motivo de bloqueo.
También se corrigió el chequeo estricto de sesión ausente en el verificador.

### BH. Decisiones técnicas

Un nuevo modelo para versión y aprobación; trabajo por unidad en la
misma cola. Las dependencias se almacenan en el documento inmutable
y el scheduler las consulta sin usar IA. Sin acceso productivo.

### BI. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Planificador determinista, equipo fijado, versiones, aprobación, DAG y ciclos | APROBADO |
| Scheduler compartido, dos plazas, ejecución paralela propia y secuencial, Blackboard, verificación y presupuesto | APROBADO |
| Resolución de conflictos del Blackboard y filtro selectivo por clave | APROBADO |
| Ambos probes reales de ejecución, evidencia de paralelismo y transferencia de turno a revisor | APROBADO |
| Selección de especialidades sin incorporar participantes previamente; inferencia de alcance por impacto | FALLIDO |
| Ejecución de delegación coordinada end-to-end; conversación en red con solicitudes de unidades nuevas | NO EJECUTADO |
| Transferencia entre unidades distintas en probe real | NO EJECUTADO; comprobada en PostgreSQL con motor simulado |
| Pausa voluntaria, reanudación manual y matriz completa de recuperación/revocación nueva | FALLIDO |
| Estado del centro de ejecución, lectura de resultados y autorización | APROBADO |
| Ejecución completa y cancelación desde el navegador | NO EJECUTADO; el navegador comprobó propuesta, grafo y aprobación |
| Síntesis técnica final más allá de la proyección consolidada | FALLIDO |
| Repositorios reales y despliegue público | BLOQUEADO |
| EPERM y excepción de auditoría local | LIMITACIÓN ACEPTADA |

### BJ. Limitaciones

Los planes deterministas todavía trabajan desde la lista de proyectos
y participantes incorporados. Las recomendaciones de impacto no se
transforman automáticamente en unidades. La estrategia automática no
descompone solicitudes complejas y no se ejecutaron todos los fixtures
y combinaciones solicitados. La reconciliación tras reserva incierta es
conservadora y no reconstruye el estado del proveedor.

### BK. Preparación para fases siguientes

Pausa persistida de proveedor y atribución de modelo sirven a una futura
Fase 08. Para posteriores capacidades hay IDs persistidos de unidad, turno,
publicación y sesión, aptos para proyectar eventos reales en Pixel Office.
Ninguna fase posterior fue iniciada.

### BL. Estado final

**PARCIAL**, aun con ambos probes reales de ejecución completados.
Revisar los pendientes de BI antes de cerrar Fase 07. Fase 08 requiere
autorización expresa y el acceso a repositorios reales sigue bloqueado.
