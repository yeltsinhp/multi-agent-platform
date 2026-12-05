# Fase 08.1 — Consolidación de conexiones y recuperación universal

| Sección | Resultado |
|---|---|
| A. Resumen ejecutivo | Recuperación individual de colaboración nativa y unidades del Orquestador, matriz simulada de cinco familias, impacto de catálogo y uso por familia. Cero prompts reales nuevos. |
| B. Estado inicial y regresión | Línea base fresca: 142 unitarias, 100 integración, 19 HTTP y 8 Playwright; 16 migraciones y 64 artefactos anteriores verificados. Typecheck, lint y build pasaron. |
| C. Pendientes identificados | Recuperar Blackboard y Orchestrator por trabajo, completar la matriz con los analizadores, localizar configuraciones afectadas y medir por familia. |
| D. Arquitectura resultante | Conserva ModelResolver, Blackboard, dos plazas, leases, Worker y tablas de la Fase 08. Añade proyecciones y un comando de OWNER. |
| E. Familias de trabajo | Project Analyzer, Ecosystem Analyzer (`GRAPH`), Impact Analyzer (`IMPACT`), Blackboard Collaboration y Orchestrator. Las últimas dos comparten ejecución y turnos, distinguidos por plan. |
| F. Contrato común de recuperación | `/api/providers` proyecta familia, trabajo, estado, etapa, checkpoint presente, presupuesto, modelo disponible y reconciliación. No proyecta cuerpos de checkpoint ni IDs de sesión. |
| G. Recuperación global e individual | Operador local desbloquea el proveedor. OWNER autoriza la misma ejecución; el Worker verifica nuevamente antes de operar. Una pausa del plan no se levanta. |
| H. Recuperación de Blackboard | El fixture nativo conserva una revisión aceptada, retoma `CORRECT` rechazado con 429 y ejecuta la revisión posterior. Reserva 2→4. El fixture legado conserva dos publicaciones y repone la revisión rechazada: 3→4. |
| I. Recuperación del Orchestrator | Conserva el `WORK` publicado, recupera `VERIFY` rechazado con 401 y ejecuta el sucesor solo después de aceptación. Unidad 2→3; plan 5 reservas. |
| J. Recuperación de Project Analyzer | Conserva `ANALYZING`, resuelve el bloqueo de autenticación y ejecuta verificación y materialización pendientes. Reserva 2→4. |
| K. Recuperación de Ecosystem Analyzer | Conserva `ecosystem-analyst`, reanuda `dependency-verifier` tras 429 con plazo. Reserva 2→3. |
| L. Recuperación de Impact Analyzer | Reanuda el análisis con mismo input hash, versión y evidencias. La primera invocación fue rechazada sin resultado aceptado. Reserva 1→2. |
| M. Matriz universal | Los cinco casos específicos usan PostgreSQL `_test`, cola y runners reales, con motor simulado y autorización del proveedor y del trabajo. |
| N. Errores 401 y 429 | 401 en Project y Orchestrator; 429 con plazo en Ecosystem y sin plazo en Impact y Blackboard. Se reutilizan las regresiones de plazo y bloqueo concurrente de la Fase 08. |
| O. Reconciliación de sesiones | Se rechaza recuperación individual con sesión pendiente; el Worker reconcilia sus sesiones. En Blackboard y Orchestrator, una sesión interrumpida durante un envío sin resultado confirmado queda `MODEL_OUTCOME_UNCERTAIN`. |
| P. Presupuesto | Los contadores sobreviven a la recuperación. Se contabiliza el rechazo que llegó al proveedor y nunca se reintroducen etapas ya aceptadas en los cinco escenarios. |
| Q. Revocación | Pruebas de membresía, archivado de proyecto, participante, asignación, consentimiento, grant y snapshot de permisos; la vigencia de comparticiones usa la comprobación del Blackboard. |
| R. Impacto de modelos | Se distinguen observación válida, caducada, vacía e inaccesible. Se conserva procedencia y fecha. |
| S. Modelos explícitos y heredados | `fixture-explicit-missing` del agente, `fixture-inherited-missing` heredado, modelo fijado de turno y preferencia descriptiva separados. |
| T. Agentes y planes afectados | En los fixtures se detectaron referencias explícitas, heredadas y fijadas. La vista señala asignación, proyecto, plan, unidad, manifiesto y ejecución cuando existen. La observación histórica de Fase 08 no sirve para declarar ausencias actuales en el catálogo real. |
| U. Métricas por familia | Trabajos por estado, reservas, duración, turnos por modelo y estado, correcciones aceptadas, respuestas observadas y autorizaciones. No hay un total exacto de intentos enviados o de resultados históricos por invocación. |
| V. Prevención de doble contabilización | Reservas sumadas una sola vez por trabajo. Turnos y respuestas se muestran por separado; dos autorizaciones concurrentes producen un solo evento. |
| W. Interfaz | Panel existente con recuperación individual, impacto, uso y periodo de consulta. |
| X. Autorización | Operador local global, OWNER del Workspace para cambio individual, MEMBER consulta; filtros de tenant, sesión Better Auth y comando de colaboración restringido a `_test`. |
| Y. Persistencia y migraciones | No se agregaron tablas ni migraciones. Se reutilizan turnos, eventos y observaciones. |
| Z. Pruebas unitarias | 142 pasaron y una se omitió por `EPERM` al crear un symlink. |
| AA. Pruebas de integración | 106 pasaron en PostgreSQL `_test`, incluidas las cinco familias y sus métricas observables. |
| AB. Pruebas HTTP | 20 pasaron: incluyen uso por periodo, lectura MEMBER, recuperación idempotente por OWNER y rechazo cruzado y por rol. |
| AC. Pruebas Playwright | 8 pasaron: incluyen el panel existente y la autorización de recuperación individual en un fixture simulado. |
| AD. Seguridad | Sin cambio de autenticación, tokens, repositorios reales ni nuevos prompts. Continúa sandbox y límite global de dos plazas. |
| AE. Typecheck, lint y build | Pasaron, junto con Docker Compose, los healthchecks, generación Prisma, migraciones dev/test y `git diff --check`. |
| AF. Auditoría | `prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`; GHSA-7589-6fvf-x4pw / CVE-2026-121707. `npm audit` y `npm audit --omit=dev` reportan tres entradas altas de la misma cadena. Effect ofrece 3.22.1; Prisma 7.10.1 sigue fijando 3.20.0 y no se identificó una actualización compatible de Prisma 7. |
| AG. Artefactos | Seis `artifacts/phase-08-1-*.json`; se preservan 64 históricos. |
| AH. Archivos modificados | Servicios `provider-{manager,models,recovery,usage}.ts`, endpoint `/api/providers`, panel de proveedores, runners de colaboración, diagnóstico, fixtures, pruebas y scripts de fase. |
| AI. Comandos de reproducción | Véase debajo. |
| AJ. Problemas encontrados | La cola ya preservaba publicaciones pero faltaba el comando individual para turnos rechazados. Las pruebas de lease distinguen ahora una revisión pendiente sin envío de una sesión con resultado incierto. El recorrido de proveedores en Playwright restaura el Workspace compartido al finalizar. |
| AK. Criterios de aceptación | Clasificación detallada debajo. |
| AL. Limitaciones | Datos de uso históricos incompletos; no se deduce identidad, suscripción, cuota, tokens o costes. Se conserva el bloqueo de repositorios reales. |
| AM. Preparación para Fase 09 | Quedan las proyecciones y eventos del panel existente; no se implementa monitoreo nuevo ni se inicia la fase. |
| AN. Estado final | Recuperación e impacto verificados en el alcance local y simulado. Métricas de intentos parcialmente observables. Los seis artefactos nuevos y los 64 anteriores pasaron sus verificadores. Fase 09 sin iniciar. |

## Reproducción

```powershell
& ./scripts/phase-08-1/run-regression.ps1
npm exec -- tsx scripts/phase-08-1/verify-evidence.ts
```

La exportación de integración solo produce evidencia simulada. `verify-evidence.ts`
lee los seis artefactos, comprueba su consistencia y no abre sesiones.

| Evidencia | Archivo |
|---|---|
| Blackboard nativo y legado | [`phase-08-1-blackboard-recovery.json`](../../artifacts/phase-08-1-blackboard-recovery.json) |
| Unidad y sucesor del Orchestrator | [`phase-08-1-orchestrator-recovery.json`](../../artifacts/phase-08-1-orchestrator-recovery.json) |
| Cinco familias | [`phase-08-1-universal-recovery-matrix.json`](../../artifacts/phase-08-1-universal-recovery-matrix.json) |
| Impacto del catálogo observado | [`phase-08-1-model-impact.json`](../../artifacts/phase-08-1-model-impact.json) |
| Consultas de uso en los Workspaces sintéticos de las cinco familias | [`phase-08-1-family-usage-metrics.json`](../../artifacts/phase-08-1-family-usage-metrics.json) |
| Regresión, auditoría y verificación anterior | [`phase-08-1-final-regression.json`](../../artifacts/phase-08-1-final-regression.json) |

## Clasificación

| Estado | Criterios |
|---|---|
| APROBADO | Recuperación individual por OWNER, conservación de resultados y presupuesto, idempotencia, catálogo desconocido frente a ausencia, proyección de impacto y separación de cuotas externas. |
| LIMITACIÓN | Identidad, suscripción, cuotas y costes no observados; symlink omitido por `EPERM`; auditoría con hallazgo transitivo pendiente. |
| PARCIAL | La proyección conserva reservas exactas y observaciones verificables por familia, pero no puede reconstruir todos los intentos enviados ni todos sus desenlaces a partir del historial disponible. La matriz de 401/429 demuestra recuperación en las cinco familias y no prueba todas las combinaciones de error, revocación y lease en cada una. |
| NO EJECUTADO | Acceso a repositorios reales, cambios de cuenta, generación de errores reales y Fase 09. |

[Arquitectura y contrato](../architecture/phase-08-1-universal-provider-recovery.md)

## Resumen compartible

La Fase 08.1 demuestra en PostgreSQL de pruebas que las cinco familias
pueden continuar tras un bloqueo del proveedor sin perder resultados
aceptados ni reiniciar el presupuesto. El operador local habilita el motor;
el OWNER autoriza el trabajo y el Worker verifica los permisos al retomarlo.
El panel existente muestra modelos afectados y uso observable por familia.
Los intentos que el historial no permite reconstruir quedan como
desconocidos. No se enviaron prompts reales ni se inició la Fase 09.
