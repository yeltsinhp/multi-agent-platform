# Fase 06.1 — Consolidación del Blackboard

### A. Resumen ejecutivo

**PARCIAL sobre fixtures.** Se completaron los dos probes nuevos: hubo
feedback semántico real, corrección del autor y aprobación en una nueva
sesión independiente. Una evaluación real de alternativas produjo una
recomendación que solo se hizo efectiva después de una aprobación de
testing. La revocación activa quedó demostrada con motor simulado. Quedan
los límites de AL y AM para el cierre del protocolo completo.

### B. Estado inicial

Se revisaron Git, instrucciones del repositorio, documentación 05–06, código
de los analizadores y sus servicios, Worker, contratos de colaboración,
ContextBuilder, esquema, migraciones y pruebas. La base contenía trabajo
sin commit; se conservó. El verificador de Fase 06 corroboró los nueve
artefactos. No se repitieron los probes ni análisis aprobados.

### C. Regresión inicial

Docker sano en loopback, cliente generado y diez migraciones en `_test`.
Pasaron 122 unitarias, 44 de integración, 14 HTTP y cuatro Chromium;
una prueba se omitió por EPERM. Typecheck, ESLint, build, evidencia y
`git diff --check` también pasaron.

### D. Problemas identificados

La revisión se representaba por publicaciones sin unidad de revisión;
el límite solo contaba solicitudes humanas. Las decisiones no tenían
una clave exclusiva efectiva. Los turnos dependían de la posición en el
checkpoint. La revalidación no tenía un caso controlado que devolviera
una respuesta válida después de revocar.

### E. Arquitectura resultante

Se conservaron Blackboard, Worker, Agent Manager, Skill Manager,
TeamManifest y ModelResolver. El runner de feedback ejecuta únicamente
sus turnos pendientes y registrados; no planifica trabajo abierto.
[Arquitectura y transiciones](../architecture/phase-06-1-feedback-conflict-resolution.md).

### F. Ciclo general de revisión

El servicio interno valida el original y fija responsable y verificador.
Un turno de revisión identifica la versión exacta a evaluar. Un
veredicto con cambios genera un turno de corrección dependiente del
feedback y una nueva revisión dependiente del resultado corregido.
Se admiten hallazgos, propuestas, decisiones, planes, artefactos y
resultados finales con los mismos contratos.

### G. Feedback estructural y semántico

Zod valida formato, campos, tipos y veredicto; el servidor valida las
referencias. Una salida inválida bloquea el turno sin publicar ni consumir
ronda semántica. Un feedback válido especifica publicación, evidencia,
motivo, errores, aspectos a preservar y criterios de corrección.

### H. Publicaciones corregidas

Las correcciones son entradas nuevas del autor responsable. Guardan el
ID del original y el ID de feedback, el contenido revisado, los cambios
y la referencia de evidencia. El original y el veredicto previo se
conservan. El siguiente veredicto revisa el nuevo ID.

### I. Límites de rondas

Hasta dos correcciones semánticas por revisión. El plan de prueba admite
de una a cinco reservas por ejecución, con 65 segundos por prompt y los
límites de ContextBuilder. El flujo real consumió una ronda. La prueba
determinista agotó dos rondas y terminó `REJECTED`. Reintentos de formato
requieren una intervención explícita y cuentan como reserva de modelo.

### J. Detección de conflictos

Dos opciones de decisión distintas que compiten por la misma clave
exclusiva generan un registro único. Dos propuestas pueden coexistir como
alternativas. OWNER puede declarar manualmente su incompatibilidad y
pedir una evaluación a un verificador en el banco de pruebas. No hay
inferencia automática de contradicciones en texto libre.

### K. Resolución de conflictos

`OPEN`, `RESOLUTION_PROPOSED`, `RESOLVED` y `BLOCKED`. El resultado técnico
puede recomendar uno de los candidatos o declarar evidencia insuficiente.
El rechazo humano devuelve a `OPEN`; una aprobación obsoleta se rechaza.
Solo se bloquea la revisión o finalización que depende de esa clave.

### L. Aprobación humana

La recomendación no cambia la decisión efectiva. OWNER aprueba o rechaza
la propuesta exacta. La aprobación crea una entrada `USER` y actualiza el
puntero en la misma transacción. El probe usó un actor autorizado de
testing, no una decisión humana de producción.

### M. Concurrencia de decisiones

La prueba PostgreSQL publica simultáneamente dos decisiones
incompatibles. Ambas sobreviven, una ocupa el puntero, el par canónico
deduplica el conflicto y la resolución enlaza la decisión sustituida. Se
verificó que MEMBER y una propuesta no vigente no cierran el conflicto.

### N. Modelo de turnos

`CollaborationTurn`: ID persistente, posición, tipo, revisión o conflicto,
entrada, dependencia, participante versionado, ronda, intento, lease,
sesión, modelo, contexto, digest, resultado y tiempos. El snapshot del
especialista se resuelve por referencia al participante fijado.

### O. Máquina de estados

`PENDING → RUNNING → COMPLETED`; bloqueo o cancelación pueden ocurrir
antes o durante ejecución. La reconciliación puede devolver un intento
a `PENDING` después de confirmar la inactividad. `COMPLETED` y el lease
reemplazado impiden publicar. Los estados de turno, revisión, ejecución,
tarea y sesión son distintos.

### P. Recuperación

Entrada, estado, creación del turno siguiente y checkpoint se guardan juntos.
Las pruebas vencieron el lease después del feedback y después de una
corrección: se retomó el trabajo pendiente y no se repitieron los resultados
aceptados. No se intenta recuperar el estado interno del proveedor.

### Q. Revocación durante generación

Se revalidan pertenencia, Workspace, proyecto, tarea, asignación, retiro,
consentimiento y grants. Una versión nueva no invalida por sí sola el
pin histórico. Las pruebas simularon revocación activa con confirmación
y sin confirmación, grant vencido antes de generar y retiro después
de recibir una respuesta válida. También ejercieron pérdida de membresía,
archivado de Workspace, proyecto y tarea, deshabilitación de asignación
y retiro de permiso de IA del grant con una respuesta en vuelo.
La reconciliación no envió otro prompt.

### R. Protección contra resultados tardíos

La reserva y la publicación vuelven a validar las filas de autorización
bajo candados PostgreSQL y comprueban el token vigente. Se probó que una
respuesta válida no se publica después de una revocación, incluso al
llegar mientras la transacción de revocación tiene el candado. Las
publicaciones aceptadas previamente se conservan. La revocación no
retira datos ya transmitidos.

### S. ContextBuilder

12 mensajes, 1.200 caracteres por mensaje y 12.000 totales. El
contexto crítico incluye original, feedback, corrección o alternativas
según turno, con evidencia vigente y restricciones. Se rechaza contexto
crítico incompleto en lugar de truncarlo. Solo se comparten los datos
autorizados del proyecto sintético y se distinguen de la política.

### T. Interfaz

Las pantallas existentes muestran revisiones, correcciones, conflictos,
decisiones efectivas, intentos, sesiones, modelos, resultados y motivo
de bloqueo e interrupción. OWNER registra conflictos, autoriza o rechaza
resoluciones y revoca consentimiento o el participante. MEMBER consulta
las publicaciones compartidas.

### U. Persistencia y migraciones

La migración aditiva `20261204140000_collaboration_feedback` añade
`CollaborationReview`, `CollaborationTurn`, `CollaborationConflict` y
`CollaborationDecision`, retiro y revocación explícitos. Las claves
compuestas acotan a tarea y Workspace. La tabla de decisiones sirve
como puntero por clave; el historial es de entradas inmutables.

### V. Probe real de corrección semántica

Ejecución `cmx8zxnoy000uwgw3vfrc39di`. Original controlado:
«Las pruebas de ejecución confirmaron que catalogCode puede convertirse
a entero sin pérdida de información». El verificador observó que no
existieron pruebas ni trazas y solicitó `CHANGES_REQUESTED`. El autor
corrigió que el contrato exige una cadena y que convertir `0042` a entero
elimina ceros y no permite representar `A-17`. Se aprobó la versión
corregida, ronda 1. La primera corrección devolvió `changes` como lista;
se descartó, se explicitó el tipo de salida y se retomó el turno.

Referencias: original `cmx8zxnoa000swgw30b9veraz`, feedback
`cmx8zxv8q000wwgw36v3c768j`, corrección `cmx8zzpkj0000f8w3duc7qyc2` y
veredicto nuevo `cmx8zzvtg0002f8w3156tt5ao`.

### W. Probe real de evaluación de conflicto

Ejecución `cmx8zy1ka0015wgw3et2z45rh`, conflicto `cmx8zy1jr0014wgw3zgb48shw`.
Dos alternativas controladas exigían `string` e `integer` para el mismo
campo. El verificador explicó que son excluyentes y recomendó conservar
la cadena. La propuesta quedó pendiente, sin decisión efectiva. El actor
de pruebas autorizó `cmx8zy92d0018wgw33tx9onvm` y cerró el conflicto.
La recomendación evaluada fue `cmx8zy91h0017wgw3f9iyc6hz`.

### X. Evidencias de sesiones

| Turno | Especialista publicado | Sesión OpenCode |
|---|---|---|
| Feedback inicial | `fixture-contract-reviewer` v2 | `ses_dbed75198ffex81QwTcQM1Q7pl` |
| Corrección descartada por estructura | `fixture-contract-author` v2 | `ses_dbed72ba1ffeeK3yTMKBve96X1` |
| Corrección aceptada | `fixture-contract-author` v2 | `ses_dbed5fec0ffe7PhD1mSGPsj3SK` |
| Nueva revisión | `fixture-contract-reviewer` v2 | `ses_dbed5dbdaffe6tqCKEhJ5ziJF8` |
| Evaluación del conflicto | `fixture-contract-reviewer` v2 | `ses_dbed70b8cffeimANcZb2HFbvph` |

Modelo efectivo: `openai/gpt-6.2-sol`, elegido mediante ModelResolver.
El verificador de evidencias contrastó las sesiones sin enviar prompts.

### Y. Presupuesto de IA

Cinco prompts propios confirmados de seis autorizados, cuatro salidas
aceptadas, un intento estructural descartado, una corrección semántica.
Cero delegaciones y cero eventos de retry devueltos por cinco logs.
Tiempo conjunto de ambos comandos de probe: 45,494 s. Sin `401` ni `429`.
Los logs no cuentan todas las solicitudes internas del proveedor.

### Z. Pruebas unitarias

Incluyen contexto indispensable sin truncamiento, entrada no visible,
feedback concreto y diferencia entre problema de forma y de contenido.

### AA. Pruebas de integración

PostgreSQL `_test` y motores controlados: cadena exacta de revisión,
presupuesto, concurrencia, aislamiento de una clave conflictiva,
revocación, rechazo tardío, reconciliación y precedencia del lease.

### AB. Pruebas HTTP

Autenticación, acceso cross-workspace, MEMBER sin mutación, consulta de
revisión y corrección, estado revocado y aprobación de propuesta vigente.

### AC. Pruebas Playwright

Incluyen un conflicto abierto, una revisión corregida, un turno
bloqueado y autorización de una evaluación de fixture desde OWNER.

### AD. Pruebas de seguridad

Se preserva la evidencia real de interrupción de Fase 03.3. El mecanismo
`stopOwnedSession` no se modificó. Solo los tests de Fase 06.1 con motor
simulado ejercieron la revocación; se comprobó que una sesión ajena no
recibió una orden de interrupción. No se usaron repositorios reales.

### AE. Typecheck, lint y build

Resultados y tiempos de la última regresión: véase AI.

### AF. Auditoría

`npm audit --json`: salida 1, tres entradas altas.
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`.
[Aviso oficial GHSA-7589-6fvf-x4pw / CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw):
arreglado en Effect 3.22.1. El registro oficial sigue devolviendo Prisma
7.10.1 como versión más nueva de la rama 7. npm propone bajar a 6.12.0;
no se hizo downgrade ni override. La excepción sigue limitada al
desarrollo local.

### AG. Artefactos

| Artefacto | Origen |
|---|---|
| [semantic-review](../../artifacts/phase-06-1-semantic-review.json) | Original controlado y feedback real |
| [correction-cycle](../../artifacts/phase-06-1-correction-cycle.json) | PostgreSQL y OpenCode real |
| [decision-conflicts](../../artifacts/phase-06-1-decision-conflicts.json) | PostgreSQL, evaluación simulada |
| [conflict-resolution](../../artifacts/phase-06-1-conflict-resolution.json) | Evaluación real y aprobación de testing |
| [turn-state-machine](../../artifacts/phase-06-1-turn-state-machine.json) | PostgreSQL y motor simulado |
| [revocation-evidence](../../artifacts/phase-06-1-revocation-evidence.json) | Generación activa simulada |
| [recovery-evidence](../../artifacts/phase-06-1-recovery-evidence.json) | Reconciliación simulada |
| [prompt-budget](../../artifacts/phase-06-1-prompt-budget.json) | Reservas y sesiones reales observadas |

### AH. Archivos creados y modificados

Schema y migración en `packages/database/`; contratos, servicios y
pantallas en `apps/web/`; runner en `apps/worker/src/`; integración,
mocks y navegador en `tests/` y `apps/web/tests/`; scripts reproducibles
en `scripts/phase-06-1/`; arquitectura e informe en `docs/`.

### AI. Comandos de reproducción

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
npm exec -- tsx scripts/phase-06-1/verify-evidence.ts
npm audit --json
git diff --check
```

| Comando | Código | Duración | Resultado |
|---|---:|---:|---|
| Docker Compose con `--wait` | 0 | 0,69 s | Desarrollo y `_test` saludables |
| `db:check:test` / `db:generate` | 0 / 0 | 0,91 / 1,86 s | `_test` y Prisma 7.10.1 verificados |
| `db:migrate` / `db:migrate:test` | 0 / 0 | 1,38 / 1,72 s | 11 migraciones en ambas bases |
| `typecheck` | 0 | 11,79 s | Raíz, base de datos, web y Worker |
| `lint` | 0 | 4,07 s | ESLint |
| `test` | 0 | 1,27 s | 124 aprobadas, una omitida por EPERM |
| `test:integration` | 0 | 59,28 s | 62 aprobadas; última ejecución con exportación de evidencia |
| `build` | 0 | 9,50 s | Next.js |
| `test:http` | 0 | 10,60 s | 16 aprobadas |
| `test:e2e` | 0 | 27,35 s | 6 aprobadas |
| Verificador 06 / verificador 06.1 | 0 / 0 | 0,79 / 0,73 s | 9 y 8 artefactos respectivamente |
| `npm audit --json` | 1 | 2,30 s | Tres entradas altas |
| `git diff --check` | 0 | 0,06 s | Sin errores |

Exportación determinista: `MAP_EXPORT_FEEDBACK_EVIDENCE=1` y
`npm exec -- vitest run tests/integration/collaboration-feedback.test.ts`.
Con una nueva autorización y un conjunto de artefactos de trabajo
separado, el comando es `npm exec -- tsx scripts/phase-06-1/probe.ts --confirm`,
con `MAP_REAL_FEEDBACK_PROBE=1` y el modelo operativo configurado. El
CLI reserva el presupuesto mediante creación exclusiva del archivo; no
sobrescribe la ejecución entregada. `resume-probe.ts` solo acepta el
fallo estructural específico que ocurrió en la ejecución registrada.
Observar otra vez las sesiones propias con
`verify-evidence.ts --observe-owned-sessions` no consume IA.

### AJ. Problemas encontrados

La salida `changes` en formato lista agotó el primer intento de
corrección y bloqueó ese turno. El segundo intento usó el mismo
feedback y respetó el contrato explícito de cadena. Una primera regresión
Chromium obtuvo tres fallos: un selector encontraba el texto tanto en el
contenido visible como en el detalle JSON y dos inicios de sesión
recibieron HTTP 429 de Better Auth. Se ajustó el selector y el límite de
la configuración de navegador aislada con base `_test`; estos 429 no
procedieron de OpenCode. En una primera ejecución ampliada de integración,
dos fixtures de archivado omitieron `archivedAt` y PostgreSQL rechazó
su escritura; tres casos siguientes quedaron sin cupo al no finalizar
esos prompts simulados. Se corrigieron los fixtures y su limpieza.
Sigue el aviso de `pg` por consultas solapadas y la omisión por EPERM.

### AK. Decisiones técnicas

Historial append-only, un puntero efectivo por clave, aprobación humana
separada de evaluación técnica, publicación ligada al lease y
validación de autorización transaccional. Encolado de IA reservado a
fixtures `_test`; presupuestos cerrados y herramientas deshabilitadas.

### AL. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Feedback semántico real, corrección por el autor y nueva revisión independiente | APROBADO |
| Diferencia estructural/semántica, dos rondas, versiones y referencias inmutables | APROBADO |
| Conflicto determinista y manual; evaluación real; autorización separada y trazable | APROBADO |
| Turnos persistidos y recuperación de feedback/correcciones en el flujo nuevo | APROBADO |
| Turnos previos de Fase 06 como filas del nuevo modelo | NO EJECUTADO; conservan los checkpoints previos |
| Revocación activa simulada, lease, interrupción y respuesta tardía | APROBADO |
| Probe de revocación en OpenCode real | NO EJECUTADO; se reutiliza el mecanismo y evidencia de 03.3 |
| Protocolo de revisión multidominio con referencias y evidencia arbitrarias del Blackboard | FALLIDO; el runner se limita a la evidencia sintética de un proyecto |
| Detección semántica de incompatibilidades sin un par registrado | FALLIDO; el verificador evalúa las alternativas de pares registrados |
| Consulta de revisiones y turnos, conflictos y aprobación en HTTP/Chromium | APROBADO |
| Artefactos verificables de 06 y 06.1 | APROBADO |
| Repositorios reales y despliegue público | BLOQUEADO |
| Auditoría Prisma y prueba EPERM en desarrollo local | LIMITACIÓN ACEPTADA |

### AM. Limitaciones

El flujo general selecciona un original y evidencia sintética de un solo
proyecto. No hay reasignación activa al autor ni registro de todos los
intentos como entidades históricas; el intento estructural del probe se
conservó en el artefacto. La evaluación del par requiere un conflicto
registrado y no automatiza la resolución de varios conflictos encadenados.
La cobertura de permisos efectivos se limita a sesiones con herramientas
denegadas; no se amplió a sesiones con permisos configurables.
Persisten TOCTOU, reparse points, EPERM y falta de aislamiento completo
del sistema operativo en Windows.

### AN. Preparación para Fase 07

Los contratos de revisión, decisión, conflicto, los turnos y la
revalidación transaccional son interfaces reutilizables. Antes de abrir
la siguiente fase, revisar los puntos parciales y decidir expresamente
qué límites se aceptan. La presente entrega no inicia Fase 07.

### AO. Estado final

**PARCIAL**, con ambos probes nuevos completados, cinco prompts
confirmados y repositorios reales bloqueados. Pendiente de revisión del
usuario y de autorización expresa para una fase posterior.
