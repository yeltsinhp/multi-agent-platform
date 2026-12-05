# Fase 06.2 — Blackboard multiproyecto

### A. Resumen ejecutivo

**PARCIAL sobre fixtures.** El flujo de revisión usa participantes de
distintos proyectos, evidencia con destinatario explícito, conflictos
versionados de más de dos alternativas y lectura común de turnos. Se
validó una proyección autorizada de impacto que excluye una rama ajena.
Siguen pendientes la prueba de reanudación legada exitosa y la concurrencia
con autores participantes distintos.

### B. Estado inicial

Se inspeccionaron Git, esquema y once migraciones, Blackboard, runner,
cola, leases, checkpoints, analizador de proyectos y ecosistemas, catálogo
de especialistas, permisos, ModelResolver y pruebas previas. El árbol
contenía trabajo previo sin commit y se conservó.

### C. Regresión inicial

Los verificadores confirmaron nueve y ocho artefactos. Docker, Prisma,
typecheck, ESLint, 124 unitarias (una omitida por EPERM) y 62 integraciones
pasaron en la corrida inicial. El build de esa corrida se solapó con los
primeros cambios y encontró el cliente anterior sin el modelo nuevo y
un import del escáner incompatible con el target web. Esa corrida no
constituyó una baseline fresca de build, HTTP o navegador. Véase AB.

### D. Limitaciones identificadas

`enqueueFeedback` exigía un proyecto; el runner resolvía exactamente una
evidencia contra el proyecto del participante. El conflicto tenía un
par fijo. Los checkpoints de 06 se consultaban como JSON sin contrato
de turnos. El runner de esa fase contenía el fixture concreto del probe.

### E. Arquitectura resultante

Se reutilizan el almacenamiento de colaboración, Worker, ModelResolver,
TeamManifest y mecanismo de interrupción. El flujo de revisión existente
se amplió sin crear un scheduler. [Arquitectura](../architecture/phase-06-2-multiproject-blackboard.md).

### F. Generalización del runner

Proyecto desde la asignación del participante, referencias fijadas por
digest y validación por turno. Identidad, versión y permisos efectivos
provienen del snapshot; la política de herramientas vacía se conserva.
El adaptador de probes antiguos mantiene su plan concreto solo por
compatibilidad.

### G. Participantes multiproyecto

Un especialista del productor y otro independiente del consumidor,
cada uno con su manifiesto y versión. Una tarea de prueba incorpora un
tercer proyecto, cuya evidencia no se autorizó ni se incluyó.

### H. ContextBuilder

Separa política, objetivo y restricciones de datos no confiables. La
visibilidad se evalúa además del alcance. Límites: 12 mensajes, 1.200
caracteres por mensaje y 12.000 totales; una referencia requerida que no
cabe causa bloqueo. Se transmiten extractos o resúmenes persistidos,
sin acceder a archivos del proyecto.

### I. Autorización de evidencias

OWNER autoriza el cruce para una tarea, evidencia exacta, digest y
participante. El Worker revalida proyecto, Workspace, vigencia, grant
de transmisión de IA y consentimiento de ejecución. Revocar la
autorización afecta a los turnos que requieren esa referencia. La
autorización no cambia la audiencia del mensaje.

El plan consentido puede incluir informes fijados de ecosistema e impacto.
Solo se proyectan relaciones confirmadas y caminos respaldados por
evidencias autorizadas y vigentes de sus proyectos; no se envían ramas
fuera de alcance ni datos de sistemas externos.

### J. Feedback multiproyecto

El motor simulado recibió la propuesta de eliminar ceros iniciales y
el contrato del consumidor. Solicitó cambios, el autor devolvió una
corrección que preserva la representación como texto y otro turno aprobó
el nuevo ID. La secuencia persistida conservó una ronda semántica y
la independencia de autor y verificador. Se venció el lease entre el
feedback y la corrección: la recuperación no regeneró el feedback aceptado.

### K. Conflictos múltiples

Un conjunto por clave abierta, aristas de incompatibilidad, revisión y
propuesta desplazada. Añadir una alternativa no altera publicaciones ya
registradas. Una alternativa sin incompatibilidad explícita puede coexistir.

### L. Resolución de conflictos

Identifica todos los candidatos y la revisión que se evaluó. La API
distingue recomendación, autorización OWNER y decisión efectiva.
El contrato admite elegir, combinar, rechazar todas, pedir información
o mantener abierto con resolución parcial. El recorrido nuevo comprobó
la sustitución de una recomendación obsoleta y la aprobación de la nueva.

### M. Concurrencia

Cuatro publicaciones simultáneas en PostgreSQL conservaron secuencias
1–4 y una sola decisión efectiva. Quedó un conflicto con cuatro
miembros. Una quinta alternativa elevó la revisión e invalidó la
propuesta anterior. Las operaciones usan el candado de tarea y las
restricciones de unicidad existentes.

### N. Dependencias bloqueadas

`hasDecisionDependencyBlock` consulta la clave concreta. Una revisión
que dependa de esa clave se bloquea ante conflicto abierto. Una actividad
independiente puede evaluarse por separado; no hay replanificación
automática de una ejecución bloqueada.

### O. Compatibilidad histórica

Proyección de solo lectura desde checkpoint y publicación corroborada.
La prueba proyectó los tres turnos aceptados del artefacto secuencial real
de Fase 06 y conservó sus identificadores de sesión. No se reescribieron checkpoints ni se
materializaron sesiones.

### P. Contrato unificado de turnos

Estado, proyecto, participante, versión, dependencias, intento, ronda,
sesión, modelo, resultado, fechas y checkpoint donde existen. `source`
distingue `NATIVE` y `HISTORICAL_CHECKPOINT`; lo desconocido aparece vacío
y una asociación histórica incompleta se marca `UNKNOWN`.

### Q. Recuperación

El adaptador legado rechaza checkpoints que no correspondan al prefijo
de publicaciones y versiones. PostgreSQL acreditó este bloqueo y la
conservación del JSON con cero solicitudes reservadas. El flujo nuevo
recuperó el lease multiproyecto sin repetir el feedback aceptado.
No se volvió a ejecutar una generación histórica real.

### R. Revocación

Motor simulado: retiro de evidencia y archivado del productor y del
consumidor durante generación. Una respuesta tardía no publica; una
sesión ajena permanece sin cambios. La comprobación transaccional de
06.1 y la interrupción de sesión propia se conservaron.

### S. Interfaces para el Orquestador

`getTask`, `nativeTurn`, `readHistoricalTurns`, `turnReadiness`,
`hasDecisionDependencyBlock` y `readCollaborationEvidence`. Se mantiene
la cola común con máximo dos ejecuciones. Estas interfaces no eligen
participantes ni crean planes de trabajo.

### T. Persistencia y migraciones

`20261204160000_collaboration_multiproject` añade autorizaciones de
evidencia y revisiones de conflicto. El conjunto inicial usa el par
histórico, sin backfill destructivo; el historial de ampliaciones conserva
aristas acumuladas y referencias a propuestas anteriores.

### U. Interfaz

Detalle de tarea: agentes por proyecto, evidencias autorizadas y
revocadas para OWNER, revisiones y alternativas, decisión efectiva,
turnos históricos y nativos con procedencia. MEMBER ve el subconjunto
compartido y no administra autorizaciones.

### V. Fixtures

Productor `eco-a-core`, consumidor `eco-a-client` y adaptador
`eco-a-wrapper`. Se usan datos sintéticos persistidos; no se instalan
dependencias ni se ejecutan sus aplicaciones. La prueba concurrente
usa publicaciones controladas de un actor OWNER.

### W. Pruebas unitarias

Se amplía la cobertura de alcance cruzado, audiencia y separación entre
dependencia de un turno y bloqueo de una decisión.

### X. Pruebas de integración

PostgreSQL: revisión entre proyectos, retiro de autorización, archivado
de ambos proyectos, concurrencia con cuatro publicaciones y proyección
histórica desde evidencia conservada, bloqueo de recuperación histórica
incompleta y proyección de impacto que excluye la rama ajena.

### Y. Pruebas HTTP

El recorrido existente de feedback, revocación y aprobación usa
participantes de dos proyectos. Verifica permisos de OWNER y MEMBER
para leer autorizaciones y turnos.

### Z. Pruebas Playwright

El recorrido existente de revisión y resolución muestra proyectos,
evidencia compartida y procedencia de los turnos nativos. La capa visual
no usa motores reales.

### AA. Pruebas de seguridad

Bloqueo de evidencia cruzada no autorizada antes de reservar, revocación
activa, rechazo tardío y conservación de una sesión ajena. Proyectos
reales bloqueados; TOCTOU, reparse points, EPERM y falta de aislamiento
del SO permanecen documentados.

### AB. Typecheck, lint y build

Véase la tabla de validación final en AH.

### AC. Evidencias anteriores conservadas

Se conservaron los 9 artefactos de Fase 06 y los 8 de Fase 06.1. Las
pruebas previas reales acreditan el motor y su protocolo; la extensión
multiproyecto y los conjuntos se comprobaron con motores simulados.

### AD. Consumo de IA

**Cero prompts reales nuevos**. Los verificadores se ejecutaron sin
búsqueda de sesiones ni llamadas al modelo. No se repitieron probes.

### AE. Auditoría

`npm audit --json`: salida 1 (3,11 s), tres altas en
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`.
[GHSA-7589-6fvf-x4pw / CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
se corrige en Effect 3.22.1. Prisma 7.10.1 sigue siendo el último de la
rama 7 consultada; npm recomienda un downgrade mayor a 6.12.0. Sin
downgrade ni override; excepción de desarrollo local.

### AF. Archivos modificados

`packages/database/prisma`, servicios de `apps/web/lib/server/collaboration*`,
runners de colaboración de `apps/worker/src`, interfaz de tareas,
fixtures, pruebas HTTP/Playwright e integración, `scripts/phase-06-2`
y documentación.

### AG. Artefactos

- [multiproject-collaboration](../../artifacts/phase-06-2-multiproject-collaboration.json)
- [context-authorization](../../artifacts/phase-06-2-context-authorization.json)
- [multiproject-feedback](../../artifacts/phase-06-2-multiproject-feedback.json)
- [multiple-conflicts](../../artifacts/phase-06-2-multiple-conflicts.json)
- [conflict-concurrency](../../artifacts/phase-06-2-conflict-concurrency.json)
- [historical-turn-compatibility](../../artifacts/phase-06-2-historical-turn-compatibility.json)
- [orchestrator-contracts](../../artifacts/phase-06-2-orchestrator-contracts.json)
- [regression-security](../../artifacts/phase-06-2-regression-security.json)

### AH. Comandos de reproducción

```powershell
docker compose up -d --wait
npm run db:check:test
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run typecheck
npm run lint
npm test
$env:MAP_EXPORT_MULTIPROJECT_EVIDENCE='1'
npm run test:integration
Remove-Item Env:MAP_EXPORT_MULTIPROJECT_EVIDENCE
npm run build
npm run test:http
npm run test:e2e
npm exec -- tsx scripts/phase-06/verify-evidence.ts
npm exec -- tsx scripts/phase-06-1/verify-evidence.ts
npm exec -- tsx scripts/phase-06-2/verify-evidence.ts
npm audit --json
git diff --check
```

| Comando | Código | Duración |
|---|---:|---:|
| Docker Compose con healthchecks | 0 | 0,71 s |
| `db:check:test` / `db:generate` | 0 / 0 | 0,92 / 1,96 s |
| `db:migrate` / `db:migrate:test` | 0 / 0 | 1,34 / 1,70 s |
| `typecheck` | 0 | 11,68 s |
| `lint` | 0 | 4,21 s |
| `test` (126 aprobadas, una omitida por EPERM) | 0 | 1,26 s |
| `test:integration` (69 aprobadas) | 0 | 75,01 s |
| `build` | 0 | 8,63 s |
| `test:http` (16 aprobadas) | 0 | 10,90 s |
| `test:e2e` (6 aprobadas) | 0 | 26,62 s |
| Verificadores 06 / 06.1 / 06.2 (9 / 8 / 8 artefactos) | 0 / 0 / 0 | 0,73 / 0,78 / 0,67 s |
| `npm audit --json` | 1 | 3,11 s |
| `git diff --check` | 0 | 0,05 s |

La migración se aplicó en desarrollo y `_test`; ambas bases quedaron con
12 migraciones y sin pendientes.

### AI. Problemas encontrados

Una corrida inicial se solapó con la edición del schema. Se aisló la
validación de ruta del escáner en el Worker y se regeneró Prisma.
La primera validación final detectó una inferencia `any[]` en un
fixture nuevo; se corrigió con el tipo de la evidencia persistida.
Al añadir recuperación por lease al caso multiproyecto, el recorrido
superó el timeout predeterminado de cinco segundos; se acotó esa prueba
a 15 segundos sin cambiar el timeout operativo.

### AJ. Decisiones técnicas

Autorización por evidencia, destinatario y tarea; revisiones almacenadas
en el conflicto existente; lectura histórica sin migrar checkpoints;
reutilización de los contratos y del lease del Worker.

### AK. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Revisión entre proyectos, evidencia permitida y rechazo de acceso no autorizado | APROBADO |
| Conflictos múltiples, concurrencia, puntero único y rechazo de resolución obsoleta | APROBADO |
| Dependencias de decisión, contrato unificado e historial preservado | APROBADO |
| Rechazo seguro de recuperación incompleta y recuperación multiproyecto | APROBADO |
| Reanudación completa de una ejecución legada recuperable desde PostgreSQL | NO EJECUTADO |
| Proyección de informe de impacto limitada a referencias autorizadas | APROBADO |
| Historial de migraciones dev/test, regresión HTTP y visual de OWNER/MEMBER | APROBADO |
| Prueba concurrente con autores participantes distintos | NO EJECUTADO; cuatro publicaciones de un OWNER |
| Repositorios reales y despliegue público | BLOQUEADO |
| EPERM y hallazgo de auditoría limitado a desarrollo local | LIMITACIÓN ACEPTADA |

### AL. Limitaciones pendientes

La proyección de informes de ecosistema e impacto se limita a aristas
confirmadas y rutas fundamentadas; no copia los informes completos.
La revisión en conflictos requiere candidatos relacionados de forma
explícita; el sistema no afirma detectar contradicciones arbitrarias
del lenguaje natural. No se validaron por separado todas las
disposiciones de resolución ni cada combinación de recuperación. La
prueba de tres proyectos incluye un tercero deliberadamente excluido;
no acredita una cadena de tres participantes activos con transmisiones
entre todos ellos. La corrida inicial de build se invalidó al solaparse
con cambios; su reemplazo es la validación fresca de AH.

### AM. Preparación para Fase 07

El contrato de turnos, dependencias, autorizaciones y conflictos es
reutilizable. Revisar el cierre de los pendientes de Blackboard antes
de ampliar el alcance. La siguiente fase requiere autorización expresa.

### AN. Estado final

**PARCIAL sobre fixtures.** Se conservan las pruebas reales anteriores,
con cero prompts nuevos, y el acceso a repositorios reales sigue bloqueado.
Fase 07 no iniciada.
