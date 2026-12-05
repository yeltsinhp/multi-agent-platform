# Fase 06 — Blackboard y protocolo universal de comunicación

### A. Resumen ejecutivo

**PARCIAL, con ambos probes reales aprobados.** Tareas, tablero persistente,
audiencias, versiones y coordinación fija funcionan sobre fixtures. Los
probes completaron seis publicaciones aceptadas y usaron ocho prompts
propios. Faltan partes del protocolo general señaladas en AY y AZ.

### B. Estado inicial y regresión

Los ocho artefactos de Fase 05 pasaron su verificador. Se revisaron Git,
arquitectura, contratos, Worker, migraciones y artefactos históricos. Docker
recreó la base tmpfs `_test` con las nueve migraciones iniciales. La regresión
base pasó: 118 unitarias, 41 integración, 13 HTTP y 3 Chromium; una omitida por
`EPERM`. No se repitieron probes anteriores.

### C. Stack y versiones

Node 24.14.0, npm 11.9.0, TypeScript 5.9.3, Next.js 16.4.6, React 19.3.1,
Better Auth 1.7.29, PostgreSQL 18, Prisma 7.10.1, Zod 4.6.7, OpenCode y SDK
2.4.3, React Flow 13.0.3, Vitest 4.1.12 y Playwright 1.65.2. Sin dependencias nuevas.

### D. Arquitectura

Next.js autentica y aplica permisos; PostgreSQL guarda conocimiento y
historial; el Worker existente procesa planes de prueba fijos. El Blackboard
del POC usa archivos; los analizadores tienen snapshots y checkpoints
especializados. Se conservan y se usan sus IDs de evidencia como referencias,
sin migrar registros anteriores. [Arquitectura](../architecture/phase-06-blackboard-protocol.md).

### E. Registro de tareas

Objetivo, título, criterios, restricciones, patrón, ecosistema opcional y
hasta doce proyectos autorizados. Se crea sin sesión ni permisos de disco.

### F. Niveles de contexto

Workspace, ecosistema y proyecto conservan sus identidades y versiones
existentes; Blackboard y ejecución separan historial y coordinación.
No se copian informes completos ni se hereda información implícitamente.

### G. Modelo Blackboard

Identidad estable por tarea, secuencia monotónica y cierre separado.
Las ejecuciones conservan su historial dentro del mismo tablero.

### H. Participantes

Selección explícita de asignación publicada, proyecto permitido y manifiesto.
El rol se establece por OWNER; el modelo no puede incorporarse a sí mismo.

### I. Snapshots y versionado

Se fijan definición, versión, skills, delegaciones, modelo y digest del
manifiesto en los participantes. Los probes fijan objetivo, criterios,
participantes y evidencia. El modelo resuelto queda en el checkpoint.

### J. Protocolo de publicaciones

Esquema 1: objetivo, contexto, plan, hallazgo, evidencia, pregunta, respuesta,
propuesta, decisión, delegación solicitada, revisión solicitada/resultado,
corrección, bloqueo, artefacto, handoff, estado y resultado final.

### K. Comunicación dirigida

SHARED, DIRECTED y OWNER. El servidor oculta mensajes privados y dirigidos
a MEMBER; la selección de contexto aplica destinatario y proyecto. Un
reply no puede ensanchar la audiencia.

### L. Integridad e historial

Candado por tarea, unicidad por secuencia y clave idempotente por autor,
correlación causal e inmutabilidad por trigger de actualización. Los
digests cotejan consistencia; no constituyen firmas criptográficas.

### M. Hallazgos y evidencias

Se distinguen observación, inferencia, supuesto y limitación. Las referencias
individuales resuelven evidencia de un proyecto de la tarea, en su versión
vigente. Referencias ecosistema validan pertenencia y versión de grafo.

### N. Propuestas y decisiones

Una propuesta no cambia estado ni concede permisos. Completar requiere
acción OWNER, en revisión, con decisión propia enlazada a resultado final.
No se implementó resolución de conflictos entre decisiones.

### O. Protocolo de revisión

El turno final de ambos probes recibe entradas persistidas y su evidencia.
Usa identidad, versión y sesión diferentes. Un veredicto ausente se rechaza.
Se obtuvo APPROVED en ambos probes.

### P. Feedback y correcciones

Solicitudes humanas append-only, dos por correlación, con relación al
veredicto. Los dos reintentos observados fueron correcciones de contrato
de respuesta en el verificador. El bucle semántico general no está cerrado.

### Q. Patrones de colaboración

Cuatro patrones declarativos. Secuencial sin ciclos; jerárquico requiere
arista autorizada y limita profundidad dos; paralelo sin dependencias de
turno; red permite ciclos conversacionales. Solo secuencial/red ejecutaron IA.

### R. Protocolo de turnos

Tres posiciones fijas por probe. Cada checkpoint identifica turno, entrada,
participante, versión, modelo y sesión. No hay tabla de turnos genérica ni
planificación automática.

### S. ContextBuilder

Filtra alcance, política, audiencia y referencias. Prioriza dependencias
explícitas y decisiones. Registra la selección enviada y su digest.

### T. Presupuesto de contexto

12 mensajes, 1.200 caracteres por mensaje, 12.000 caracteres de contexto,
100 entradas recientes y seguimiento de dos referencias. No son tokens.
Presupuesto fijo sin resumen mediante IA.

### U. Seguridad del contexto

Entradas separadas de reglas privilegiadas y tratadas como datos no confiables.
Herramientas denegadas. Los probes usan el informe de contrato sintético,
sin leer repositorios reales ni ejecutar sus aplicaciones.

### V. Persistencia concurrente

Tres publicaciones concurrentes en el fixture paralelo dejaron dos filas
con secuencias únicas por replay idempotente. El cambio de payload con clave
repetida se rechazó. El límite por tablero es 500 publicaciones.

### W. Estados y transiciones

Estados de tarea autorizados desde servidor; cerrar no elimina la cronología.
Ejecución y sesión no se infieren del estado de tarea ni de una asignación.

### X. Integración OpenCode

El compilador de Fase 05 emitió agentes de proyecto publicados, con
herramientas denegadas y modelo fijado por ModelResolver. Los contextos
propios confirmaron el agente seleccionado y ausencia de llamadas a herramientas.

### Y. Worker

Reclama colaboración con la cola común y los dos cupos globales por BD.
Un turno a la vez por job y cero sesiones hijas en estos probes. No se creó
otro Worker ni se habilitó encolado inteligente desde la UI.

### Z. Checkpoints y recuperación

Entrada y checkpoint se guardan en una transacción. En la recuperación
real se preservaron hallazgo/propuesta y pregunta/respuesta, y se retomó
solo el verificador pendiente. Prueba determinista de lease expirado
acreditó que el token previo no se pudo renovar.

### AA. Cancelación

Solicitud idempotente, interrupción de sesión propia reutilizando 03.3 y
bloqueo cuando no se puede confirmar. La prueba de Fase 06 canceló un trabajo
pendiente y conservó sus entradas. No hubo nueva interrupción real.

### AB. Modelo de datos y migraciones

`CollaborationTask`, `CollaborationProject`, `CollaborationBoard`,
`CollaborationParticipant`, `CollaborationEntry`, `CollaborationRecipient`,
`CollaborationExecution`. Migración aditiva `20261204120000_collaboration_blackboard`
aplicada por separado en dev y `_test`: diez migraciones.

### AC. Interfaz de tareas

`/dashboard/tasks` y `/dashboard/tasks/:taskId`: alta, proyectos, patrón,
ecosistema, participantes y cambios de estado. API
`GET|POST /api/tasks?workspaceId=…`; `GET` acepta `taskId` para detalle.

### AD. Interfaz Blackboard

Timeline filtrable, autor, audiencia, referencias, mensajes y ejecuciones
persistidas. Participantes y criterios visibles. Cancelación desde ejecución
activa autorizada, sin botón de ejecución productiva.

### AE. Visualización de colaboración

Cronología tabular y referencias a respuestas. No se agregó grafo React Flow
de colaboración; la visualización de ecosistemas se conserva.

### AF. Roles y autorización

OWNER muta, MEMBER consulta entradas compartidas. Better Auth, origen local,
validación del servicio y FKs compuestas. No hay RLS.

### AG. Fixtures

A secuencial y D red con contrato `GET /books`; B jerárquico validado como
regla de delegación, sin sesiones; C publicaciones concurrentes en _test;
E acceso y audiencia; F expiración/reclamación y replay de checkpoints;
G asociación de dos proyectos y filtrado determinista de contexto ajeno.

### AH. Probe secuencial real

`cmx8yhpoj00122ww3jm66mwqo`: `FINDING → PROPOSAL → REVIEW_RESULT`.
Secuencia 1: `cmx8ykkuy0000c4w31uzk0mb6`, marcador `BB-75d196dcf7ac`.
Se evaluó el riesgo de cambiar el tipo de un campo en `BookList` sin
afirmar que exista una prueba de ejecución. Veredicto APPROVED.

### AI. Probe en red real

`cmx8yhpy600182ww3ss6jw1e1`: `QUESTION → ANSWER → REVIEW_RESULT`.
Secuencia 1: `cmx8yhwmz00192ww331h8icrv`, marcador `BB-d084f9280672`.
La respuesta fundamentó el riesgo de incompatibilidad del contrato.
Veredicto APPROVED.

### AJ. Evidencia de información compartida

Los checkpoints de turnos 2 y 3 contienen IDs y contenido de publicaciones
anteriores realmente leídas de PostgreSQL. Los resultados copiaron el
marcador y el `replyToId`. El marcador se introdujo en el primer prompt,
no se duplicó en los siguientes fuera de la selección de contexto.

### AK. Sesiones independientes

| Agente v2 (sin skills asignadas) | Secuencial | Red |
|---|---|---|
| `catalog-analyst` | `ses_dbefa602effeOMs012ROQ8qeUm` | `ses_dbefc4820ffefEBFYFsDO2mJEm` |
| `catalog-specialist` | `ses_dbefa3f6cffeFmnZTqdzNLvaBx` | `ses_dbefc2684ffenz4UinDjUdwg1x` |
| `catalog-verifier` | `ses_dbef917ccffeKh4Ng1YU3FmASp` | `ses_dbef9f9dbffe9XSDNIuOgY0XaL` |

Modelo efectivo de las seis publicaciones: `openai/gpt-6.2-sol`.
Sesiones de verificación descartadas: `ses_dbefa1c76ffeA8L0n13TQKiwvi`
y `ses_dbefc00a7ffefRcIhzbwnh5F5x`.

### AL. Presupuesto de IA

8/8 prompts confirmados en contextos propios; seis aceptados y dos
descartados por veredicto nulo. Cero delegaciones y cero eventos de
reintento devueltos en ocho logs; no representa el número de solicitudes
internas. No hubo 401/429. Los intentos y fechas están en los JSON.

### AM. Pruebas unitarias

Contratos de identidad/audiencia, selección y presupuesto de contexto,
patrones y diferencia entre ciclos conversacionales y de ejecución.

### AN. Pruebas de integración

Persistencia y FKs en PostgreSQL, publicaciones paralelas, replay,
inmutabilidad, lectura, lease vencido y cancelación de pendientes.
Los fixtures reales usan el mismo runner sobre `_test`.

### AO. Pruebas HTTP

Autenticación, prohibición de mutación MEMBER, falsificación de sesión,
visibilidad reservada y transición inválida.

### AP. Pruebas Playwright

OWNER registra una tarea y publica un hallazgo; MEMBER lee la cronología.
El caso nuevo no cubre incorporación de participante desde navegador.

### AQ. Pruebas de seguridad

Cross-workspace, intento de suplantación, ampliación de audiencia,
visibilidad privada, retención histórica y exclusión de contexto de otro
proyecto. No se ejerció revocación durante una generación real.

### AR. Typecheck, ESLint y Build

| Comando | Salida | Resultado |
|---|---:|---|
| `docker compose up -d --wait` | 0 | Dev y `_test` saludables |
| `npm run db:check:test` / `npm run db:generate` | 0 / 0 | Base de pruebas y cliente Prisma validados |
| `npm run db:migrate` / `npm run db:migrate:test` | 0 / 0 | Migración aplicada en ambas bases |
| `npm run typecheck` | 0 | 14,0 s |
| `npm run lint` | 0 | 4,1 s |
| `npm test` | 0 | 122 aprobadas, 1 omitida (`EPERM`), 1,2 s |
| `npm run test:integration` | 0 | 44 aprobadas, 12,9 s |
| `npm run build` | 0 | 8,4 s |
| `npm run test:http` | 0 | 14 aprobadas, 4,4 s |
| `npm run test:e2e` | 0 | 4 aprobadas, 18,3 s |
| `npm exec -- tsx scripts/phase-06/verify-evidence.ts` | 0 | Nueve artefactos |
| `git diff --check` | 0 | Sin errores |

Se conserva el aviso de deprecación de `pg` sobre consultas solapadas.

### AS. Auditoría de dependencias

`npm audit --json`: código 1, tres entradas altas.
`GHSA-7589-6fvf-x4pw` / `CVE-2026-121707`: Effect 3.20.0 por Prisma 7.10.1.
[Aviso oficial](https://github.com/advisories/GHSA-7589-6fvf-x4pw) indica
corrección en Effect 3.22.1. La rama Prisma 7 termina en 7.10.1 consultada,
y npm propone Prisma 6.12.0. No se validó corrección compatible ni se aplicó
override. Excepción local.

### AT. Archivos creados y modificados

Schema y migración en `packages/database`; protocolo y servicio en
`apps/web/lib/server/collaboration*`; API, pantallas y dashboard; cola y
runner; tipos del adaptador y ruta de exportación para Worker; pruebas,
scripts y documentación.

### AU. Artefactos

| Evidencia | JSON |
|---|---|
| Persistencia | [blackboard-persistence](../../artifacts/phase-06-blackboard-persistence.json) |
| Protocolo | [message-protocol](../../artifacts/phase-06-message-protocol.json) |
| Selección | [context-selection](../../artifacts/phase-06-context-selection.json) |
| Secuencial | [sequential-collaboration](../../artifacts/phase-06-sequential-collaboration.json) |
| Red | [network-collaboration](../../artifacts/phase-06-network-collaboration.json) |
| Revisión | [review-cycle](../../artifacts/phase-06-review-cycle.json) |
| Concurrencia | [concurrency-recovery](../../artifacts/phase-06-concurrency-recovery.json) |
| Seguridad | [security-validation](../../artifacts/phase-06-security-validation.json) |
| Presupuesto | [prompt-budget](../../artifacts/phase-06-prompt-budget.json) |

### AV. Comandos de reproducción

```powershell
docker compose up -d --wait
npm run db:check:test
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run build
npm run test:http
npm run test:e2e
npm exec -- tsx scripts/phase-06/verify-evidence.ts
npm audit --json
git diff --check
```

Para exportar las pruebas deterministas focalizadas:
`MAP_EXPORT_COLLABORATION_EVIDENCE=1` y
`npm exec -- vitest run tests/integration/collaboration.test.ts`.
El probe consumió el presupuesto con `MAP_REAL_COLLABORATION_PROBE=1`,
modelo seleccionado y `npm exec -- tsx scripts/phase-06/probe.ts --confirm`;
sus dos recuperaciones están reservadas y el presupuesto agotado.

### AW. Problemas encontrados

Un preflight devolvió `MODEL_UNAVAILABLE`, sin prompt. Dos verificadores
devolvieron `verdict: null`; no publicaron. Se explicitó el contrato y se
recuperaron los checkpoints. Un primer recorrido Chromium no encontró
el selector de tipo; se agregó su etiqueta accesible.

### AX. Decisiones técnicas

Blackboard inmutable con secuencia DB, fila de checkpoint ligada al commit
de entrada y coordinación deliberadamente fija. Se conservan las estructuras
previas y sus límites.

### AY. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Tareas, Blackboard, participantes versionados, secuencia, aislamiento e idempotencia | APROBADO |
| Contexto selectivo, scopes, presupuesto y anti-suplantación | APROBADO |
| Secuencial y red reales, sesiones independientes y transferencia persistida | APROBADO |
| Worker común, lease, checkpoints y reanudación de turnos pendientes | APROBADO |
| Jerárquico y paralelo como reglas declarativas | APROBADO |
| Ciclo semántico completo de revisión/corrección y conflictos de decisiones | FALLIDO; alcance no implementado por completo |
| Regresión, OWNER/MEMBER, typecheck, ESLint, build y artefactos | APROBADO |
| Cancelación de generación real de colaboración | NO EJECUTADO; se reutiliza la evidencia del mecanismo de 03.3 |
| Grafo de colaboración | NO EJECUTADO; timeline disponible |
| Auditoría y symlink EPERM en desarrollo local | LIMITACIÓN ACEPTADA |
| Repositorios reales | BLOQUEADO |

### AZ. Limitaciones

No hay runner jerárquico o paralelo real, turnos genéricos ni manejo
completo de conflictos técnicos. Contextos superiores son referencias
limitadas; no hay una interfaz general para adjuntar contratos y pruebas.
Persisten TOCTOU, reparse points y falta de aislamiento completo del SO.

### BA. Preparación para Fase 07

Contratos `taskInput`, `publication`, `validateTurnDependencies`,
`buildCollaborationContext`, manifiestos y leasing común. Completar el ciclo
de feedback y probar revocación/cancelación en ejecución antes de ampliar
el coordinador. No iniciar esa fase sin revisión y autorización expresa.

### BB. Estado final

**PARCIAL sobre fixtures; probes reales secuencial y red completados.**
Fase 07 no iniciada y acceso productivo bloqueado.
