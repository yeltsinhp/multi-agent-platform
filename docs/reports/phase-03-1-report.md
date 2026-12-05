# Fase 03.1 — Consolidación del Universal Project Analyzer

### A. Resumen ejecutivo

**PARCIAL.** Se corrigió el recorrido visual de MEMBER y se reforzaron la
lectura, la vigencia de los checkpoints y la cancelación. Los repositorios
reales permanecen bloqueados. La validación real de IA queda **BLOQUEADA** por
falta de confirmación de disponibilidad del proveedor y de autorización
expresa para consumir solicitudes en esta fase. Se realizaron **cero**.

### B. Estado inicial y regresión

Se revisó el código y la documentación de las fases previas, migraciones y
artefactos. Git contenía cambios previos, que se conservaron. La línea base
del 2 de diciembre aprobó unitarias 90/90 (`3993 ms`), integración 18/18
(`2562 ms`), HTTP 11/11 (`4665 ms`), typecheck (`24793 ms`), lint (`53478 ms`)
y build (`16298 ms`), todos código 0. Playwright falló, código 1 (`4094 ms`),
con `P2037`. `db:check:test` aprobó (`3434 ms`). PostgreSQL dev y `_test`
estaban saludables. No se observó un Worker persistente; se validó su
ejecución puntual en las suites. OpenCode respondió con versión 2.4.3 sobre
loopback sin consumir modelos.

### C. Stack y versiones

Windows, Node.js 24.14.0, npm 11.9.0, TypeScript 5.9.3, Next.js 16.4.6,
React 19.3.1, PostgreSQL 18, Prisma 7.10.1, Better Auth 1.7.29, Zod 4.6.7,
Vitest 4.1.12, Playwright 1.65.2 y OpenCode/cliente 2.4.3.

### D. Corrección del flujo MEMBER

Se observó `P2037` (`too many clients already`) en la línea base y una
reproducción visual falló de forma intermitente incluso antes de llegar a
MEMBER. `getPrisma()` solo reutilizaba el cliente fuera de producción;
en `next start`, cada llamada podía crear otro pool. La corrección reutiliza
un cliente por proceso, también en producción. El flujo visual completo pasó
tras el cambio. No se modificaron los permisos de MEMBER.

### E. Pruebas Playwright

Se recorre login, registro y autorización local OWNER, inventario ejecutado
por el Worker, informe, confirmación e historial. Un contexto de navegador
separado inicia sesión como MEMBER, selecciona Workspace mediante el selector
y abre detalle e informe. Comprueba ausencia de acciones visuales y rechazo
de inicio por API. No se cubren visualmente propuestas reales de IA ni toda la
matriz de recuperación.

### F. Seguridad Windows

Se endureció la sintaxis temprana de raíz y archivo, se revisan ancestros, se
comparan identificadores exactos del descriptor y tiempos antes y después,
y se revalida acceso justo antes de leer. Junction y enlace duro NTFS se
probaron con fixtures; el symlink de archivo devolvió `EPERM` al crearse y se
marcó omitido. También se probaron sustitución de raíz, cambio concurrente de
archivo y revocación antes del consumo del descriptor.

### G. Confinamiento efectivo

`realpath` y `lstat` no eliminan TOCTOU. No se verificaron todos los reparse
points ni volumen/unidad mapeada. No hay lector nativo por handles ni un
proceso con ACL restringidas. Se mantiene el gate de fixtures en CLI y Worker.
El [diseño técnico](../architecture/phase-03-1-security-recovery.md) describe la
transición y enlaza las referencias oficiales de Node y Microsoft.

### H. Autorización de directorios

La solicitud web no activa permisos. La aprobación local comprueba máquina,
Workspace, proyecto, OWNER vigente e identidad física. El Worker vuelve a
comprobar grant, vencimiento y membresía durante las etapas y antes de consumir
archivos. La revocación no puede deshacer una lectura que ya haya empezado.

### I. Consentimiento para procesamiento mediante IA

`TRANSMIT_SANITIZED_EVIDENCE` requiere solicitud y aprobación independiente con
`--allow-ai`; el inventario local no lo concede. No se amplió el directorio
permitido de OpenCode ni se accedió a repositorios empresariales.

### J. Protección de secretos

Nuevos filtros para claves JSON, credenciales en URLs y configuraciones
habituales. Los motivos de exclusión se agregan sin volcar nombres excluidos en
el informe de inventario. Los fragmentos se manejan en memoria y solo se
reabren de manera acotada para recuperar IA; no hay copias fuente temporales.
Se aplican filtros adicionales a resultados del modelo. La detección es
heurística; no se afirma cobertura de todos los secretos o PII.

### K. Recuperación por etapas

Dos migraciones aditivas incorporan checkpoints de respuestas y sesión activa,
y el vencimiento de pausa del proveedor. El inventario reutiliza un informe y
metadatos si sus sellos siguen vigentes; las evidencias para IA se reabren
acotadamente y se cotejan por digest. Cada respuesta válida guarda hash de
entrada, sesión y fechas. La integración simula reinicio tras persistir las
tres salidas y confirma reutilización de inventario, Analyst, Verifier y
Architect sin solicitudes adicionales. No se ejecutó una matriz de caídas de
proceso independientes después de cada etapa ni se reanuda la generación interna.

### L. Cancelación real

**BLOQUEADA.** Cancelación idempotente y comprobación acotada de actividad
implementadas. Si una interrupción no se confirma, queda bloqueada y la sesión
propia se conserva para reconciliación. La recuperación se verificó con un
motor simulado. No se comprobó ninguna interrupción real en esta fase.

### M. Manejo de errores 429

Se conservan mensajes sanitizados y se distingue límite de uso estructurado de
429 genérico. `retryAfterMs`, si viene informado, se convierte en una fecha
mínima de reanudación. Sin rotación de cuentas ni reintento automático ante
bloqueo. Para autenticación, el operador puede usar `/connect`; después,
`npm run analyzer:resume -- --confirm`, respetando el plazo. El OWNER que
inició la ejecución puede reencolar la misma versión desde el checkpoint;
la acción de nueva ejecución sigue disponible por separado.

### N. Sesiones independientes

Una sesión por rol en el proceso que ejecuta la etapa, creada bajo demanda.
El verificador recibe los hallazgos releídos desde PostgreSQL; el arquitecto
solo recibe entradas que superan veredicto y comprobaciones deterministas.
En recuperación se reutilizan salidas válidas, no conversaciones de otros roles.
No hay IDs reales nuevos en 03.1; los de 03 están en su informe.

### O. Contratos de respuestas de IA

JSON delimitado, esquemas Zod estrictos y errores sanitizados. Se validan
referencias, cobertura del veredicto, IDs únicos, delegaciones y referencias
agente–skill. Hay presupuesto total de cinco solicitudes; respuestas
irrecuperables no se publican como verificadas.

### P. Probe real del fixture A

**BLOQUEADO.** Preparado un backend REST de catálogo sintético. No ejecutado.

### Q. Probe real del fixture B

**BLOQUEADO.** Preparado un frontend independiente de catálogo sintético.
No ejecutado.

### R. Comparación arquitectónica

**BLOQUEADA.** La diferencia de diseño de fixtures no es un hallazgo de IA.

### S. Agentes principales recomendados

**NO EJECUTADO.** No existen propuestas reales producidas en 03.1.

### T. Subagentes recomendados

**NO EJECUTADO** para los dos probes reales. `express-reviewer` es un resultado
del contrato simulado y solo evidencia el flujo de persistencia.

### U. Skills recomendadas

**NO EJECUTADO** para el proveedor real. `review-express` pertenece al mismo
mock. No se instaló nada.

### V. Blackboard y consistencia

Se mantienen historial, unicidad de trabajo activo y máximo dos leases.
Las salidas de recuperación se guardan bajo lease y no aparecen en la API
como checkpoints internos. El control de aislamiento sigue en aplicación y
restricciones de base, sin RLS. Las migraciones no borran datos.

### W. Pruebas unitarias

Incluyen las nuevas comprobaciones reales de filesystem Windows con fixtures.
La clasificación estructurada de OpenCode se prueba con respuestas simuladas.

### X. Pruebas de integración

PostgreSQL `_test`: inventario, roles, aislamiento, leases, salida tardía,
pausa de proveedor, revocación, reuso de etapas y reconciliación simulada.

### Y. Pruebas HTTP

Se conservan las 11 comprobaciones de regresión, incluyendo pertenencia,
sesión y origen de las mutaciones del Analyzer.

### Z. Pruebas de seguridad

**APROBADO** para hard links, junction, traversal, sintaxis ADS/dispositivo,
sustitución de raíz, cambio de archivo y exclusiones sintéticas.
**NO EJECUTADO** para creación de symlink de archivo (`EPERM`) y demás
tipos de reparse points. **BLOQUEADO** para certificación de repositorios reales.

### AA. Typecheck, lint y build

La validación se ejecutó de forma secuencial con build fresco el 3 de diciembre
de 2026. `docker compose config --quiet` y `docker compose up -d --wait`
aprobaron (dos servicios saludables en loopback). `db:generate`, `db:migrate`,
`db:migrate:test` y `db:check:test` salieron con código 0 (1909, 1908, 1897 y
1120 ms respectivamente en la ronda de migración). Quedaron siete
migraciones, dos nuevas de 03.1.

| Comando | Código | Duración | Total / aprobadas / fallidas / omitidas |
|---|---:|---:|---|
| `npm run typecheck` | 0 | 11232 ms | Sin errores |
| `npm run lint` | 0 | 4022 ms | Sin errores |
| `npm test` | 0 | 1239 ms | 96 / 95 / 0 / 1 |
| `npm run test:integration` | 0 | 3735 ms | 19 / 19 / 0 / 0 |
| `npm run build` | 0 | 9888 ms | 28 rutas |
| `npm run test:http` | 0 | 4319 ms | 11 / 11 / 0 / 0 |
| `npm run test:e2e` | 0 | 10562 ms | 1 / 1 / 0 / 0 |
| `prisma validate` | 0 | — | Esquema válido |
| `git diff --check` | 0 | — | Sin errores de whitespace |
| Probes reales de análisis y cancelación | — | — | 3 previstos, 3 bloqueados, 0 solicitudes |

Integración emitió un aviso de deprecación del driver `pg` por consultas
solapadas en un cliente. No hubo fallos de prueba ni se actualizó el driver.

### AB. Auditoría de dependencias

`npm audit`, código 1: tres entradas de severidad alta, ninguna crítica;
`prisma`, `@prisma/config` y `effect` describen una sola cadena.

### AC. Estado de vulnerabilidad Prisma

`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`.
El [aviso](https://github.com/advisories/GHSA-7589-6fvf-x4pw) /
CVE-2026-121707 se corrige en Effect 3.22.1. El [issue oficial](https://github.com/prisma/orm/issues/31125)
sigue abierto y la última rama estable Prisma 7 revisada fija 3.20.0.
**LIMITACIÓN ACEPTADA** solo para desarrollo local. Sin downgrade ni override.

### AD. Archivos creados y modificados

Lector en `packages/project-analyzer/`, cliente Prisma y dos migraciones en
`packages/database/`, `apps/worker/src/`, contratos del adaptador OpenCode,
servicio web de análisis, pruebas Vitest y Playwright, scripts en
`scripts/phase-03/` y documentación.

### AE. Artefactos de evidencia

- `artifacts/phase-03-1-cancellation-evidence.json`
- `artifacts/phase-03-1-analyzer-evidence.json`
- `artifacts/phase-03-1-architecture-comparison.json`

Los archivos registran el bloqueo y cero sesiones/solicitudes nuevas. No son
evidencia de resultados reales. `artifacts/` permanece ignorado por Git.

### AF. Comandos de reproducción

```powershell
docker compose up -d --wait
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run db:check:test
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run build
npm run test:http
npm run test:e2e
npm audit
git diff --check
```

Con disponibilidad y autorización confirmadas, el README recoge los comandos
para ambos probes reales. No forman parte de ninguna suite normal.

### AG. Problemas encontrados

Agotamiento de conexiones en SSR y falta de privilegio para crear symlink de
archivo. El proveedor local respondió a salud; eso no certifica acceso al
modelo. El `429` real documentado pertenece a Fase 03.

### AH. Decisiones técnicas

Cliente Prisma único por proceso, reutilización de checkpoints mediante hash
y sellos de metadatos, sesiones perezosas y reconciliación sin detener el
servicio compartido. Sin instalación global ni permisos elevados.

### AI. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Regresión vigente, OWNER y recorrido MEMBER | APROBADO |
| Verificación, separación de consentimiento, límites y exclusiones | APROBADO para fixtures |
| Pruebas de escape y cambios de archivo | APROBADO para los casos ejecutados |
| Symlink de archivo y reparse points no cubiertos | NO EJECUTADO |
| Recuperación de inventario y etapas compatibles, con mock | APROBADO |
| Matriz completa de recuperación y contratos adversos | NO EJECUTADO |
| Cancelación real y tres roles completos en cada fixture | BLOQUEADO |
| Propuestas reales, comparación y cierre formal | BLOQUEADO |
| Riesgo residual de Prisma local | LIMITACIÓN ACEPTADA |
| Fase 04 sin iniciar | APROBADO |

### AJ. Limitaciones pendientes

Evidencia real, matriz más amplia de cancelación/recuperación y validación
nativa de Windows. La salud del servicio local no prueba disponibilidad de
proveedor. El checklist no permite declarar completada la fase.

### AK. Estado de acceso a repositorios reales

**BLOQUEADO** en CLI y Worker. Requiere confinamiento validado y aprobación de
seguridad explícita, aun si más adelante pasan los probes sintéticos.

### AL. Recomendaciones para la Fase 04

Mantener bloqueada la Fase 04. Completar primero los probes autorizados y cerrar
las brechas de confinamiento antes de evaluar acceso productivo.

### AM. Estado final

**PARCIAL.** Sin ejecución real de IA en 03.1, cambios en repositorios reales,
commits, push ni inicio de Fase 04.
