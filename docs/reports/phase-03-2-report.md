# Fase 03.2 — Validación real del Universal Project Analyzer

### A. Resumen ejecutivo

**PARCIAL.** La matriz de recuperación se completó con respuestas controladas
y PostgreSQL real de pruebas. La validación de IA quedó bloqueada en la
comprobación previa: modelo configurado ausente del catálogo y presupuesto de
reintentos internos sin verificar. Se conserva la autorización únicamente
para fixtures sintéticos y no se inició la Fase 04.

### B. Disponibilidad del proveedor

- `opencode service status` y `opencode api get /api/info` confirmaron OpenCode
  2.4.3 en `127.0.0.1:19474`.
- `opencode models` listó 20 modelos OpenAI; ninguno coincidió con
  `openai/gpt-5.6-sol`, configurado en `opencode.jsonc`. El endpoint oficial
  `/api/model/default` devolvió `data: null` para `sandbox/analyzer-runtime`.
  Ninguna de estas comprobaciones valida una generación OpenAI efectiva.
- Se revisaron el adaptador, el Worker, el contrato público de `session.prompt`
  y el evento `session.retry.scheduled`: el contador del Worker cubre prompts
  que inicia, no los reintentos del proveedor iniciados dentro de OpenCode.
  La [documentación de proveedores de OpenCode](https://opencode.ai/docs/providers/)
  describe hasta tres reintentos por timeout de transporte.
  No se verificó un límite que asegure el máximo total autorizado.
- `npm run worker:once` devolvió código 1 por falta de identidad local en el
  arranque operativo. No se pudo confirmar un estado de pausa para una máquina
  operativa. La suite Playwright utiliza su propia identidad de prueba.
  `analyzer:resume` exige una identidad activa y un plazo vencido, y solo limpia
  campos de pausa; no acredita disponibilidad del modelo. No se ejecutó.

### C. Resultado real del fixture A

**BLOQUEADO.** El backend Express de catálogo ficticio definido en la prueba
existente no se encoló para generación real. Sin análisis, informe ni modelo
utilizado.

### D. Resultado real del fixture B

**BLOQUEADO.** El frontend React de catálogo ficticio definido en la prueba
existente no se encoló. No se reutilizó ninguna conversación histórica.

### E. Identificadores de sesiones independientes

No se crearon sesiones nuevas de Analyst, Verifier ni Architect. Las sesiones
de Fase 03 y su `429` histórico se conservan en su informe, sin contarlas aquí.

### F. Comparación arquitectónica

| Campo | Fixture A | Fixture B |
|---|---|---|
| Diseño del fixture | Backend REST de catálogo | Frontend independiente de catálogo |
| Lenguaje, framework y módulo declarados en fixture | TypeScript, Express, `src/server.ts` | TSX, React, `src/App.tsx` |
| Arquitectura detectada por IA | Sin resultado | Sin resultado |
| Responsabilidades, especialistas, permisos, evidencias y limitaciones verificadas por IA | Sin informe | Sin informe |

La diferencia del código sintético es conocida por construcción; la comparación
de hallazgos reales queda **BLOQUEADA**.

### G. Agentes principales recomendados

Ninguno producido por IA para A ni B.

### H. Subagentes recomendados

Ninguno producido por IA para A ni B. El revisor Express de la suite es un mock.

### I. Skills recomendadas

Ninguna producida por IA para A ni B. No existen justificaciones verificadas
por el proveedor para estas recomendaciones.

### J. Evidencia de cancelación real

**BLOQUEADA**, sin sesión activa propia que interrumpir. La integración conserva
la prueba de cancelación simulada y reconciliación. El probe independiente de
03.1 comprueba actividad del motor; no sustituye una cancelación iniciada por el
Worker con `CANCELLED`, lease liberado y persistencia comprobada.

### K. Matriz de recuperación

Se reconstruyeron seis checkpoints de interrupción sobre filas reales de
PostgreSQL `_test`. El modelo fue simulado. Se verificaron dos reclamantes,
reuso de etapas válidas, comprobación de grant y rechazo del lease anterior.

| Corte persistido | Variante | Etapas de modelo reutilizadas | Nuevos prompts simulados | Resultado |
|---|---|---:|---:|---|
| `SCANNING` | Vigente | 0 | 3 | `COMPLETED`, reutiliza inventario |
| `ANALYZING` | Vigente | 1 | 2 | `COMPLETED` |
| `VERIFYING` | Vigente | 2 | 1 | `COMPLETED` |
| `PROPOSING_AGENTS` | Vigente | 3 | 0 | `COMPLETED` |
| `ANALYZING` | Contenido modificado | 0 | 3 | `COMPLETED`, huella regenerada |
| `VERIFYING` | Grant revocado | 0 | 0 | `BLOCKED` |

### L. Cantidad de solicitudes realizadas

**0 prompts reales**, incluido diagnóstico y cancelación; por tanto, 0
reintentos atribuibles a esta fase. No se provocó un `401` o `429`.

### M. Pruebas automatizadas

Las pruebas deterministas se ejecutaron sin conexión a modelos. Dev y `_test`
estaban saludables. `db:check:test`, generación y migraciones en ambos
entornos aprobaron: siete migraciones existentes, ninguna nueva.

### N. Typecheck, ESLint y Build

Regresión final del 3 de diciembre de 2026:

| Comando | Código | Duración | Resultado |
|---|---:|---:|---|
| `npm run db:check:test` | 0 | 1283 ms | Base `_test` validada |
| `npm run db:generate` | 0 | 2760 ms | Cliente generado |
| `npm run db:migrate` / `npm run db:migrate:test` | 0 / 0 | 2688 / 2821 ms | Sin migraciones pendientes |
| `npm run typecheck` | 0 | 15437 ms | Sin errores |
| `npm run lint` | 0 | 23633 ms | Sin errores |
| `npm test` | 0 | 1629 ms | 95 aprobadas, 0 fallidas, 1 omitida |
| `npm run test:integration` | 0 | 6299 ms | 24 aprobadas, 0 fallidas |
| `npm run build` | 0 | 15604 ms | 28 rutas |
| `npm run test:http` | 0 | 5370 ms | 11 aprobadas, 0 fallidas |
| `npm run test:e2e` | 0 | 12771 ms | 1 escenario OWNER/MEMBER aprobado |
| `git diff --check` | 0 | — | Sin errores |

La primera pasada detectó un error de tipos en las tuplas parametrizadas de
Vitest. Se sustituyeron por casos nombrados y se repitió la regresión completa.
Integración mantiene el aviso de deprecación de `pg` por consultas solapadas.

### O. Seguridad Windows y limitaciones

Persisten las ventanas TOCTOU, las limitaciones de Node en Windows y los reparse
points no certificados. La prueba de symlink sigue omitida por `EPERM`. El
lector continúa limitado a fixtures y OpenCode a `sandbox/`. No se modificaron
ACL, privilegios ni configuración global. Cierre funcional y certificación
para repositorios reales son aprobaciones independientes.

### P. Observación de Prisma

`npm audit` salió con código 1: tres entradas altas de una sola cadena
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`. Sigue vigente
`GHSA-7589-6fvf-x4pw` / `CVE-2026-121707`. La excepción sigue limitada al
desarrollo local. No hubo cambios de dependencias.

### Q. Archivos creados o modificados

`tests/integration/project-analyzer-worker.test.ts` amplía el caso existente
con una matriz y exportación opt-in; `README.md` enlaza este informe.
Se agregaron este informe y cinco artefactos locales. No se modificaron el
Worker, el escáner, el adaptador ni la configuración de modelos.

### R. Artefactos de evidencia

- `artifacts/phase-03-2-analyzer-fixture-a.json`
- `artifacts/phase-03-2-analyzer-fixture-b.json`
- `artifacts/phase-03-2-architecture-comparison.json`
- `artifacts/phase-03-2-cancellation-evidence.json`
- `artifacts/phase-03-2-recovery-matrix.json`

Los primeros cuatro documentan el bloqueo; el quinto contiene los resultados
simulados, eventos y los IDs de análisis de `_test`. No hay IDs de sesión real
ni material sensible. Se conservaron los artefactos históricos.

### S. Comandos de reproducción

```powershell
opencode service status
opencode models
npm run db:check:test
$env:MAP_RECOVERY_MATRIX_EVIDENCE='1'
try { npm run test:integration } finally { Remove-Item Env:MAP_RECOVERY_MATRIX_EVIDENCE }
npm run typecheck
npm run lint
npm test
npm run build
npm run test:http
npm run test:e2e
npm audit
git diff --check
```

El probe existente de consolidación usa el Worker y Blackboard reales con
fixtures. Antes de habilitarlo, comprobar el modelo de la ubicación y el límite
efectivo de intentos totales, incluidos los internos. Si falta autenticación,
`/connect` es una acción manual. No se debe levantar una pausa sin resolver su
causa.

### T. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Matriz, revalidación y resultados tardíos | APROBADO |
| Regresión final, typecheck, ESLint y build | APROBADO |
| Disponibilidad real de la configuración OpenAI | BLOQUEADO |
| Informes A y B y tres sesiones reales independientes por fixture | BLOQUEADO |
| Recomendaciones, evidencias y comparación real | BLOQUEADO |
| Cancelación real del Worker | BLOQUEADO |
| Artefactos y conservación de historial | APROBADO |
| Repositorios reales y Fase 04 sin iniciar | APROBADO |

### U. Problemas pendientes

Seleccionar una configuración OpenAI vigente, verificar el límite de
reintentos antes de consumir, confirmar disponibilidad y ejecutar ambos
fixtures. Falta comprobar cancelación real desde el Worker, además de la
certificación independiente de confinamiento Windows.

### V. Estado final y recomendación

**PARCIAL.** Mantener sin cerrar el Analyzer sobre fixtures hasta obtener
evidencias reales. Mantener bloqueados los repositorios reales y no iniciar
Fase 04. No se realizaron commits ni push.
