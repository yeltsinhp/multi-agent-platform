# Fase 06.3 — Validación final del Blackboard

## Resultado y alcance

**COMPLETADA FUNCIONALMENTE SOBRE FIXTURES.** Las dos validaciones
pendientes y la regresión completa aprobaron. El Blackboard queda
preparado como base del Orquestador de Fase 07, cuya ejecución no se inició.

Validación sobre PostgreSQL `_test` y motores simulados; cero prompts
reales nuevos. Esta fase cubre dos pendientes del
[informe 06.2](phase-06-2-report.md): reanudar una ejecución válida desde
un checkpoint legado y procesar publicaciones concurrentes de participantes
distintos. Los probes reales de 06 y 06.1 se conservan como evidencia de
aquellas fases.

## Auditoría y línea base

El runner histórico ya tenía la ruta de recuperación por lease, pero la
prueba solo proyectaba checkpoints conservados o ejercitaba el bloqueo de
uno incompleto. No faltaban datos en los artefactos aprobados: faltaba un
fixture ejecutable que reprodujera el prefijo histórico en PostgreSQL.

La concurrencia anterior probaba el candado y el puntero exclusivo mediante
cuatro publicaciones de OWNER. El coordinador carecía de una frontera
interna para confirmar una propuesta estructurada de un turno con autoría
derivada del participante y registrar, en la misma transacción, su impacto
sobre el conflicto. No se reutilizó la API de publicación humana para
atribuir propuestas a agentes.

Regresión inicial: Docker saludable, cliente Prisma generado, doce
migraciones sin pendientes en desarrollo y `_test`; 126 unitarias
aprobadas, una omitida por `EPERM`, 69 integraciones, 16 HTTP y 6 Playwright.
Typecheck, ESLint, build, `git diff --check` y los tres verificadores
anteriores pasaron. Se inspeccionaron los servicios de colaboración,
versiones, autorización, cola, leases, datos de turnos y estado de Git.
Se conservaron los cambios preexistentes.

## Recuperación desde PostgreSQL

Se persistió un fixture sintético en el formato de Fase 06: array con
posición, publicación aceptada, participante, versión, sesión, contexto,
digest, selección y modelo efectivo. No se copiaron IDs de sesión de
OpenCode. El fixture creó tres participantes publicados y fijados, dos
publicaciones aceptadas, un tercer turno pendiente y un lease vencido.

`claimNextWorkerAnalysis` reclamó la fila; `runCollaboration` comprobó el
prefijo mediante `readHistoricalTurns`, cotejó orden, autoría y causalidad
con las publicaciones y revalidó versiones, permisos y evidencia. El
verificador simulado recibió los dos IDs previos por ContextBuilder.
**Dos turnos completados se reutilizaron, uno pendiente se ejecutó y se
inició un solo prompt simulado**. El Worker añadió la tercera publicación
y su checkpoint conservando intactos los dos previos. La ejecución quedó
`COMPLETED`, sin sesión activa y con lease liberado. Ejecutar otra vez
el mismo claim no inició trabajo adicional.

Un checkpoint incompleto y otro incompatible quedaron bloqueados antes de
reservar solicitudes. También se rechazaron consentimiento revocado y
asignación deshabilitada. Una prueba separada retuvo una respuesta válida
del primer worker, venció su lease, reclamó con un segundo worker y
confirmó que solo se almacenó el resultado del segundo. Los artefactos
registran resultados, no tokens de lease.

## Concurrencia y autorización

Cuatro especialistas distintos del fixture, cada uno con asignación,
versión fijada y manifiesto, emitieron cuatro respuestas simuladas para
la misma clave exclusiva. Se abrieron cuatro transacciones PostgreSQL
distintas y se sincronizaron mediante una barrera antes de solicitar el
candado de tarea. PostgreSQL serializó la aceptación, sin atribuir autoría
al actor administrativo. `acceptProposalTurn` toma la identidad del turno,
valida sesión y modelo de la respuesta, lease, membresía, asignación y
evidencias, y guarda propuesta, secuencia, resultado y conflicto.
No gestiona planificación ni abre sesiones.

Se conservaron las cuatro propuestas y sus secuencias únicas en un solo
conflicto (revisión 3). La repetición devolvió el mismo ID; un cuerpo
distinto para el mismo turno se rechazó. Una quinta alternativa de un
participante vigente elevó la revisión a 4 y volvió obsoleta la evaluación
anterior. El runner de feedback produjo una nueva recomendación simulada.
Antes de la autorización había **cero decisiones efectivas**. MEMBER no
pudo autorizar; OWNER emitió la decisión efectiva, quedó **una sola**
y el conflicto pasó a `RESOLVED`. Las cinco propuestas se conservaron.

Se rechazaron el Workspace ajeno, identidad suministrada en el cuerpo,
asignación deshabilitada, participante retirado y lease anterior. La
operación nueva es interna y está restringida a `_test`. Mantiene las
autorizaciones existentes y no transforma propuestas en decisiones.

## Correcciones y regresión

- Recuperación legada: fail-closed ante formato inválido, prefijo fuera
  del plan o referencias que no coinciden con la evidencia fijada.
- Aceptación de propuestas: se reutilizaron la transacción de tarea,
  el conjunto versionado, el acceso a evidencia y la resolución OWNER.
  No se añadió esquema ni migración.
- En las primeras pruebas aparecieron errores de inferencia de listas y
  dos parámetros Prisma que incluían `boardId` donde solo aplicaban
  `workspaceId` y `taskId`. Se corrigieron en el fixture y el servicio.
- El registro de códigos de salida, cantidades y duración se entrega en
  [final-regression](../../artifacts/phase-06-3-final-regression.json).
  Windows PowerShell rechazó `utf8NoBOM` al exportar el registro; se
  transcribieron los resultados ya ejecutados y se verificó el JSON.
  Las suites habían finalizado con código 0. Persiste el aviso de `pg`
  sobre consultas solapadas.

| Regresión final | Resultado |
|---|---|
| Unitarias | 126 aprobadas, 1 omitida por `EPERM` |
| Integración PostgreSQL | 76 aprobadas, incluidos 7 casos nuevos |
| HTTP / Playwright | 16 / 6 aprobadas |
| Typecheck / ESLint / build / `git diff --check` | Aprobados |
| Docker / Prisma | Saludables, 12 migraciones sin pendientes en ambas bases |
| Artefactos | 25 anteriores y 3 nuevos verificados |

## Artefactos y reproducción

- [Recuperación legada](../../artifacts/phase-06-3-legacy-recovery.json)
- [Concurrencia multi-autor](../../artifacts/phase-06-3-multi-author-concurrency.json)
- [Regresión final](../../artifacts/phase-06-3-final-regression.json)

```powershell
docker compose up -d --wait
npm run db:check:test
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run typecheck
npm run lint
npm test
$env:MAP_EXPORT_CLOSURE_EVIDENCE='1'
npm run test:integration
Remove-Item Env:MAP_EXPORT_CLOSURE_EVIDENCE
npm run build
npm run test:http
npm run test:e2e
npm exec -- tsx scripts/phase-06/verify-evidence.ts
npm exec -- tsx scripts/phase-06-1/verify-evidence.ts
npm exec -- tsx scripts/phase-06-2/verify-evidence.ts
npm exec -- tsx scripts/phase-06-3/verify-evidence.ts
npm audit --json
git diff --check
```

Para repetir solo las dos validaciones, incluidas sus variantes de
seguridad: `npm exec -- vitest run tests/integration/collaboration-closure.test.ts`.

## Seguridad, límites y siguiente fase

`npm audit` conserva tres entradas altas en
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`
([GHSA-7589-6fvf-x4pw / CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw)).
Effect 3.22.1 corrige el hallazgo; el registro npm consultado mantiene
Prisma 7.10.1 como versión más reciente de la rama 7 y el plan automático
propone bajar a 6.12.0. No se aplicaron cambios; la excepción es local.

Repositorios reales **bloqueados** por TOCTOU, reparse points no
certificados, prueba de symlink omitida por `EPERM` y falta de aislamiento
completo del SO. Se conserva el límite global de dos ejecuciones y el
ModelResolver. El caso de cuatro escritores comprueba la concurrencia
de **commits de turnos preparados**, sin lanzar cuatro ejecuciones ni
implementar selección, scheduling o despacho.

La reanudación aplica al formato legado cuando el prefijo puede
corroborarse con las publicaciones y los participantes fijados. No
reconstruye la generación interna del proveedor ni crea sesiones para
completar datos históricos. La evaluación de las alternativas de este
caso fue simulada; la evidencia real de interpretación semántica sigue
siendo la de Fase 06.1.

Interfaces disponibles: `readHistoricalTurns`, `nativeTurn`,
`turnReadiness`, `hasDecisionDependencyBlock`, `acceptProposalTurn`,
ContextBuilder y la cola con leases. La Fase 07 requiere revisión y
autorización expresa.
