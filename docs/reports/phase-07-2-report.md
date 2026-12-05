# Fase 07.2 — Consolidación del orquestador

## A. Resumen ejecutivo

**Completada funcionalmente sobre fixtures.** Se consolidaron las ventanas
de revocación, la evaluación individual, las síntesis no completadas y
la regresión de feedback. Las ejecuciones nuevas usaron PostgreSQL `_test`
y motores simulados. No se inició Fase 08.

## B. Estado inicial y regresión

La línea base fresca pasó: 129 unitarias, 85 integración, 17 HTTP y seis
escenarios Playwright; typecheck, ESLint y build aprobados. Una prueba de
symlinks omitida por `EPERM`. Dos healthchecks, 14 migraciones y 49 artefactos
históricos comprobados antes de modificar la implementación.

Tiempos de la línea base: typecheck 13,0 s; lint 4,6 s; unitarias 1,5 s;
integración 153,5 s; build 11,6 s; HTTP 11,4 s; Playwright 28,3 s. Todos
estos comandos devolvieron código 0.

## C. Pendientes identificados

Ordenación de revocación y publicación, criterios independientes de la
aprobación de unidad y síntesis de ejecuciones sin unidades elegibles.
El incidente del primer probe fue un límite de presupuesto.

## D. Auditoría de revocación

07.1 cubrió membresía, proyecto, participante, asignación, consentimiento,
acceso local, evidencia compartida y permisos efectivos durante generación.
Las mutaciones y las consultas eran reales en PostgreSQL; el motor, sus
sesiones y la interrupción eran simulados. La membresía antes de claim y la
revocación de delegación antes de publicar ya tenían regresión. Quedaban la
ordenación de commit, el archivado de Workspace, la frontera previa al envío,
la reanudación tras revocación y la interferencia de un lease anterior.

## E. Matriz de condiciones de carrera

| Caso | Control y escenario |
|---|---|
| A | Membresía ya inactiva antes del claim (regresión de 07.1). El scheduler verifica además el estado de las unidades candidatas, los participantes, los permisos fijados y el acceso a la evidencia. |
| B | Revocación del grant desde otra conexión mientras el Worker prepara la sesión y antes de reservar. |
| C | Ocho controles durante generación (07.1), con sesión ajena preservada. |
| D | Consentimiento revocado desde el punto de entrega de una respuesta válida. |
| E | Dos órdenes de commit: Workspace retenido por revocación; y Worker reteniendo el Workspace mientras la escritura del tablero espera. `pg_blocking_pids` comprueba la espera, no se deduce de demoras. |
| F | Expiración del lease, sustitución de Worker y deshabilitación de asignación antes de entregar la respuesta anterior. |
| G | Revocación de la relación antes de publicar la solicitud (07.1); el scheduler y el hijo vuelven a exigir una relación habilitada y un receptor autorizado. |
| H | Consentimiento del dependiente retirado durante la pausa; la reanudación requiere OWNER y autorización vigente. |

## F. Protección transaccional

`collaborationTask FOR UPDATE` ordena las operaciones de Blackboard.
Los cambios externos se ordenan con `FOR SHARE` sobre las filas pertinentes
en la transacción de publicación; se vuelve a leer el estado después del
bloqueo. La revisión, sus evaluaciones, checkpoint y liberación de
`activeSessionId` se escriben juntos. La reserva se reconcilia cuando el
Worker sabe que no invocó; un fallo de proceso entre la reserva durable
y la invocación queda como desenlace incierto.

## G. Resultados tardíos

El fence incluye ID de ejecución, token y vigencia del lease. Una respuesta
anterior no toma el lease actual, no detiene una sesión ajena ni reemplaza
checkpoint o publicación. El contenido ya enviado al proveedor no se retira.

## H. Modelo de criterios

El ID se deriva de tarea y descripción. Definición, obligatoriedad, tipo
de evidencia y unidades se incluyen en el documento versionado. Las
definiciones previas se conservan al regenerar; los criterios obligatorios
de la tarea no se pueden omitir al editar unidades.

## I. Evaluación individual

Estados: `PENDING`, `SATISFIED`, `NOT_SATISFIED`, `INSUFFICIENT_EVIDENCE`,
`BLOCKED` y `NOT_APPLICABLE`. Cada evaluación requiere justificación.
Un `NOT_APPLICABLE` obligatorio no satisface el cierre.

## J. Trazabilidad de evidencias

La evaluación conserva criterio, publicación, revisión, verificador,
evidencias, decisiones, limitación y dato faltante, según corresponda. Los
hallazgos del analizador aportan evidencia estática; un veredicto del motor
no los transforma en pruebas de ejecución, simulaciones del producto o
confirmaciones humanas.

## K. Verificación independiente

Cada revisión está ligada al autor responsable y a un verificador diferente
del mismo proyecto. Se valida la publicación exacta y el conjunto de
criterios y referencias autorizados. Las correcciones generan una nueva
publicación y una nueva evaluación; la evaluación previa sigue consultable
en el turno histórico.

La prueba de versiones conserva el mismo ID del criterio tras regenerar
el plan. Intenta autoevaluación y una revisión que señala la publicación
de la versión anterior. También separa la membresía de quien aprueba de la
de quien inicia, y prueba la revocación del aprobador antes del claim.

## L. Condiciones de finalización

La aprobación global de una unidad no satisface los criterios. `COMPLETED`
exige todas las unidades aceptadas, criterios obligatorios satisfechos,
ausencia de conflictos bloqueantes y reconciliación pendiente, y síntesis
persistida. Ejemplo: el contrato se identifica con evidencia estática,
pero la compatibilidad en ejecución queda `INSUFFICIENT_EVIDENCE`.

## M. Dependencias bloqueadas

En el caso `unit-1 → middle → leaf`, `middle` y `leaf` apuntan a la misma
causa raíz, `MODEL_REQUEST_LIMIT`. La rama independiente conserva su
hallazgo y revisión. Las unidades dependientes no consumen prompts.

## N. Detección de quiescencia

Se usan el DAG existente, los estados persistidos, los conflictos, la pausa,
el proveedor, la autorización, el presupuesto y las sesiones propias.
Las plazas se cuentan en la cola común; una unidad pendiente no las retiene.

## O. Síntesis parcial y final

Una ejecución con una rama aceptada y dependientes bloqueados da `PARTIAL`.
Un plan sin trabajo aceptado y con conflicto da `BLOCKED`. Resolver el
conflicto habilita trabajo, pero no satisface ningún criterio automáticamente.
La síntesis conserva todas las causas observables y acciones de continuación.
Un trabajo sin sesión propia que agotó los intentos de recuperación da
`FAILED` con motivo `RECOVERY_LIMIT`, incluso si no quedan unidades pendientes.

## P. Síntesis provisional

Una pausa efectiva conserva la síntesis con `provisional: true`. Una sesión
no confirmada figura explícitamente; no se reporta como detenida ni permite
una invocación duplicada tras recuperar el mismo trabajo.

## Q. Pausa y reanudación

El caso de drenaje conserva cuatro prompts usados y una unidad revisada.
El OWNER reanuda y el sucesor usa dos prompts simulados. La síntesis de
pausa permanece en el historial. Con consentimiento revocado, se rechaza
la reanudación y se preservan el presupuesto y el resultado aceptado.

## R. Regresión del feedback

El intento histórico `cmx9c9w4q0024h0w3ml9kyomv` tuvo `WORK` y `VERIFY`
completados, revisión `CHANGES_REQUESTED`, y `CORRECT` bloqueado con
`MODEL_REQUEST_LIMIT` antes de invocar. No fue un defecto del scheduler ni
un error de formato. Con cuatro prompts asignados a la unidad, el recorrido
simulado incluye corrección y revisión de la publicación exacta. Para
reproducir el límite no se amplió el plan original ni se repitió el probe.

## S. Persistencia y migraciones

`20261204200000_orchestration_criteria_synthesis_history`: agrega
`criterionAssessment` al turno y `synthesisHistory` al plan. Los documentos
de versiones y publicaciones existentes no se reescriben. No se crean
evaluaciones individuales retrospectivas.

## T. Interfaz

El panel existente muestra criterios, obligatoriedad, unidades, evidencias,
revisión, justificación, motivos, causas y síntesis provisional o final.
Las reservas mostradas proceden del contador persistido.

## U. Autorización

OWNER administra; MEMBER consulta. El Worker deriva identidades y no
acepta que el motor cambie el criterio, la evidencia autorizada o el
lease. El acceso cross-project conserva las comparticiones explícitas. Si
aprobador y solicitante son distintos, se comprueba la membresía de ambos.

## V. Pruebas unitarias

Se conserva la suite previa; los casos que requieren permisos y commits
reales se ejecutan en integración.

## W. Pruebas de integración

`orchestration-completion.test.ts` utiliza el Worker y PostgreSQL `_test`.
Incluye feedback, presupuesto, ramas, pausa, conflicto, reconciliación,
referencia a criterio de otro Workspace y carreras con más de una conexión.
`orchestration-dynamic.test.ts` conserva los casos de 07.1.

## X. Pruebas HTTP

Consulta de matriz y síntesis como MEMBER, reanudación OWNER, rechazo de
campos manipulados y aislamiento cross-workspace.

## Y. Pruebas Playwright

Caso de consulta del criterio de runtime y reanudación de un plan pausado
preparado por el Worker con motor simulado.

## Z. Typecheck, lint y build

| Validación | Resultado | Segundos | Código |
|---|---|---:|---:|
| Docker healthchecks | Dev y test saludables | 0,8 | 0 |
| `db:check:test` | Base `_test` verificada | 0,9 | 0 |
| `db:generate` | Cliente Prisma 7.10.1 | 2,0 | 0 |
| `db:migrate` / `db:migrate:test` | 15 migraciones, sin pendientes | 1,5 / 1,7 | 0 / 0 |
| Typecheck | Aprobado | 13,2 | 0 |
| ESLint | Aprobado | 4,9 | 0 |
| Unitarias | 129 aprobadas, 1 omitida | 1,5 | 0 |
| Integración PostgreSQL | 98 aprobadas | 208,7 | 0 |
| Build | Aprobado | 13,2 | 0 |
| HTTP | 18 aprobadas | 15,9 | 0 |
| Playwright | 7 aprobadas | 33,9 | 0 |
| `npm audit` | Tres entradas altas en una cadena | 2,8 | 1 |
| `git diff --check` | Sin errores de espacios | 0,1 | 0 |

Los comandos, códigos y duraciones exactos, incluida la verificación
de artefactos, están en `artifacts/phase-07-2-final-regression.json`.

## AA. Evidencias anteriores

49 archivos de Fases 06 a 07.1, incluyendo el probe real multiproyecto ya
observado. Los protocolos y formatos históricos quedan identificados como
tales. Las pruebas de esta fase no reejecutan esos probes.

## AB. Artefactos nuevos

`artifacts/phase-07-2-{revocation-races,acceptance-criteria,blocked-dependencies,partial-synthesis,feedback-regression,final-regression}.json`.
Las fuentes son Worker simulado y PostgreSQL, ejecución local de comandos y
referencia explícita a evidencia real histórica.

## AC. Consumo de IA

Cero prompts reales nuevos. No se abrió ninguna sesión real nueva.

## AD. Auditoría

`npm audit` devuelve código 1 por tres entradas altas en la cadena
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`.
[GHSA-7589-6fvf-x4pw / CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
identifica `effect@3.22.1` como primera versión corregida. El registro npm
lista 7.10.1 como la última versión de Prisma 7 y su configuración todavía
fija 3.20.0. La etiqueta `latest` de Prisma identifica una RC de versión 8,
sin compatibilidad validada. Se conserva la excepción local, sin override
ni downgrade.

## AE. Archivos modificados

- Servidor: `orchestration*.ts`, `collaboration.ts`, `collaboration-evidence.ts`.
- Worker: `collaboration-feedback-runner.ts`, `orchestration-scheduler.ts`, `queue.ts`.
  El agregador se movió a `apps/web/lib/server/orchestration-results.ts` para
  compartirlo con la cola, el Worker y los comandos humanos.
- Interfaz: `apps/web/components/orchestration.tsx`.
- Persistencia: `packages/database/prisma/schema.prisma` y la migración aditiva.
- Pruebas: `tests/integration/orchestration-completion.test.ts`,
  `tests/fixtures/{feedback-engine,feedback-views}.ts`, `scripts/run-http-tests.ts`,
  `apps/web/tests/http/foundation.test.ts` y `tests/e2e/analyzer.spec.ts`.
- Evidencia: `scripts/phase-07-2/verify-evidence.ts`, seis JSON y documentación.

## AF. Comandos de reproducción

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
foreach ($phase in @('06','06-1','06-2','06-3','07','07-1','07-2')) {
  npm exec -- tsx "scripts/phase-$phase/verify-evidence.ts"
}
npm audit
npm view prisma@7 version --json
npm view @prisma/config@latest version dependencies --json
git diff --check
```

Para regenerar los cinco artefactos simulados, usar
`MAP_EXPORT_COMPLETION_EVIDENCE=1` al ejecutar
`npm exec -- vitest run tests/integration/orchestration-completion.test.ts`.
Ejecutar suites con mutaciones de `_test` de forma secuencial.

## AG. Problemas encontrados

Las primeras iteraciones detectaron un filtro Prisma que arrastraba campos
ajenos al scope, un lock de evidencia que intentaba seleccionar una columna
`id` inexistente y una importación del analizador que no compilaba en el
bundle web. Se corrigieron mediante consultas con scope explícito, la clave
real de compartición y separación entre autorización por BD y validación
del sandbox en el Worker.

La advertencia de `pg` sobre consultas sobre una conexión ya ocupada,
presente también en la línea base, continúa siendo no bloqueante.

## AH. Decisiones técnicas

Se conserva una única cola, las dos plazas globales y el lease existente.
La síntesis proyecta el DAG y los estados originales. La inmovilidad de una
rama no impide la ejecución de una rama independiente.

## AI. Criterios de aceptación

| Criterio | Clasificación | Evidencia |
|---|---|---|
| Regresión previa | APROBADO | Suites completas y verificación de 49 JSON previos. |
| Inferencia automática de alcance | APROBADO | `orchestration-dynamic.test.ts` y evidencias de 07.1. |
| Selección dinámica | APROBADO | Regresión de catálogo de 07.1. |
| Incorporación autorizada | APROBADO | Regresión de aprobación exacta de 07.1. |
| Transferencia real conservada | APROBADO | Artefacto histórico de 07.1, sus cuatro turnos completados y sus contextos. |
| Delegación coordinada | APROBADO | Worker simulado con unidad principal, hija y continuación. |
| Comunicación en red | APROBADO | Worker simulado con publicaciones correlacionadas y destinatario explícito. |
| Matriz finita | APROBADO | A–H, en las secciones D y E. |
| Transacciones PostgreSQL concurrentes | APROBADO | Dos órdenes observados con `pg_blocking_pids`. |
| Rechazo tras revocación | APROBADO | Revocación primero, cero publicaciones. |
| Rechazo de lease anterior | APROBADO | Estado del reemplazo idéntico antes y después de la entrega tardía. |
| ID estable | APROBADO | ID derivado de tarea y descripción, fijado en el digest. |
| Evaluación individual | APROBADO | Turno de revisión con evaluaciones independientes. |
| Trazabilidad | APROBADO | IDs de publicación, revisión, verificador y evidencia fijos. |
| Aprobación general separada | APROBADO | Veredicto aprobado y criterio de runtime insuficiente. |
| Requisito obligatorio impide completar | APROBADO | Prueba del Runner y rechazo de la transición de tarea. |
| Identificar dependientes | APROBADO | `middle` y `leaf` informan la misma causa raíz. |
| Rama independiente | APROBADO | Aceptada mientras la otra rama queda bloqueada. |
| Síntesis bloqueada | APROBADO | Conflicto y sesión pendiente de reconciliación. |
| Síntesis parcial | APROBADO | Rama independiente y matriz de criterio obligatorio no satisfecho. |
| Síntesis provisional | APROBADO | Captura durante pausa, conservada en historial. |
| Conservar resultados aceptados | APROBADO | Revocación posterior a una publicación y revocación del dependiente durante pausa. |
| Conservar presupuesto | APROBADO | Pruebas de límite, reconciliación y reanudación. |
| Pausa y reanudación segura | APROBADO | OWNER, rechazo de MEMBER y revocación mientras está pausado. |
| Primer feedback bloqueado | APROBADO | Histórico y reproducción determinista con límite de dos. |
| Dos plazas globales | APROBADO | Tercer claim rechazado con dos unidades activas. |
| Typecheck, ESLint y build | APROBADO | Códigos de salida en el artefacto final. |
| Artefactos verificables | APROBADO | Seis JSON nuevos y un verificador sin IA. |
| Cero prompts reales nuevos | APROBADO | Solo motores simulados en las suites y lectura de evidencia histórica. |
| Repositorios reales bloqueados | APROBADO | Frontera de fixtures y validación de sandbox preservadas. |
| Fase 08 no iniciada | APROBADO | Sin cambio en las fases futuras. |
| Symlinks de Windows | NO EJECUTADO | Omitido por `EPERM`; no se extrapola al acceso real. |
| Auditoría sin entradas altas | LIMITACIÓN ACEPTADA | Excepción de desarrollo local; no autoriza despliegue. |
| Probes reales nuevos y validación productiva | NO EJECUTADO | Fuera del alcance autorizado. |

## AJ. Limitaciones

No se certifican TOCTOU, reparse points ni aislamiento completo del SO.
Symlinks sigue omitido por `EPERM`. El orquestador carece de un canal aprobado
para producir evidencia de ejecución del producto en esta fase.

La vigencia se comprueba al consolidar y al intentar finalizar la tarea.
Las síntesis ya emitidas conservan su contenido histórico; un cambio
externo no sustituye esas publicaciones ni autoriza otra invocación.
Los intervalos históricos de OpenCode miden el adaptador, no la
concurrencia interna del proveedor.

## AK. Preparación para Fase 08

Se conservan las interfaces y registros descritos en la
[arquitectura](../architecture/phase-07-2-orchestrator-completion.md).
No se introduce Pixel Office ni un bus nuevo.

## AL. Estado final

Se recomienda cerrar funcionalmente la Fase 07 sobre fixtures. Los
repositorios reales permanecen bloqueados. Cualquier avance a Fase 08
requiere revisión y autorización expresa.
