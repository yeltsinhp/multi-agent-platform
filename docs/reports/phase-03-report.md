# Fase 03 — Universal Project Analyzer

### A. Resumen ejecutivo

**PARCIAL.** El inventario local, la autorización y revocación, el Worker y el
historial funcionan con fixtures. El flujo inteligente completó sus etapas con
un motor simulado. El proveedor real respondió `429` al primer intento; no se
obtuvo un informe de IA real. El acceso a repositorios reales sigue bloqueado.

### B. Estado inicial y regresión

La línea base fresca de Fase 02 aprobó 71 unitarias, 10 integraciones, 9 HTTP,
typecheck, ESLint y build. La copia de trabajo contenía cambios previos sin
commit, informes y evidencias, que se conservaron.

### C. Stack y versiones

Windows, Node.js 24.14.0, npm 11.9.0, TypeScript 5.9.3, Next.js 16.4.6,
React 19.3.1, PostgreSQL 18 en Docker, Prisma 7.10.1, Better Auth 1.7.29,
Zod 4.6.7, Vitest 4.1.12, Playwright 1.65.2 y OpenCode/cliente 2.4.3.

### D. Observación de seguridad Prisma

`npm audit` sale con código 1: tres entradas altas, cero críticas. Corresponden
a una sola cadena: `prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`
([GHSA-7589-6fvf-x4pw](https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw),
CVE-2026-121707). `effect` corrige el aviso en 3.22.1 y el [issue de Prisma](https://github.com/prisma/orm/issues/31125)
seguía abierto al revisarlo. La excepción previa se limita al desarrollo local:
el Worker no usa Prisma CLI/config para procesar evidencias. No se aplicaron
downgrades, overrides nuevos ni `npm audit fix --force`.

### E. Arquitectura implementada

Next.js/Better Auth → servicios multi-tenant → PostgreSQL → Worker independiente.
La CLI local verifica y autoriza; `packages/project-analyzer` inventaría y
detecta. OpenCode recibe evidencia de fixtures opt-in desde el Worker. El
[documento de arquitectura](../architecture/phase-03-project-analyzer.md)
describe la frontera de confianza y los límites.

### F. Identidad de máquina

UUID aleatorio persistido en `.local/machine.json` y registrado en `LocalMachine`.
Plataforma y nombre local son metadatos; no se consultan MAC ni números de serie.
Windows está probado. Linux y macOS requerirán validadores y pruebas propios.

### G. Verificación de ubicaciones

`--verify-only` valida desde la CLI sin activar el grant. Los estados de
ubicación incluyen `NOT_VERIFIED`, `VERIFIED`, `NOT_FOUND`, `ACCESS_DENIED`,
`INVALID` y `UNSUPPORTED`. Se comprueban tipo, lectura, ruta canónica y huella
física; la ubicación se vuelve a validar al ejecutar.

### H. Autorización y revocación

El OWNER solicita por web; el operador local aprueba con `access:authorize`.
La CLI comprueba la solicitud, el OWNER vigente, la máquina, la ruta registrada
y el alcance. El consentimiento inteligente requiere solicitud y `--allow-ai`.
El OWNER o el operador local pueden revocar. Cambio de ruta o archivado invalida
grants; el Worker revalida estados antes de cada ejecución.

### I. Seguridad del sistema de archivos

Gate de fixtures, validación léxica/canónica, rechazo de junctions y enlaces
detectables, verificación del descriptor, rechazo de enlaces duros y límites de
lectura. Pruebas reales de traversal y junction en Windows. No se verificaron
todos los reparse points ni escapes inducidos por carreras de renombrado; Node
no ofrece aquí un recorrido por handles anclados. No se habilitan repositorios
reales ni se afirma aislamiento de SO.

### J. Protección de secretos y tratamiento de datos

Exclusiones por nombre, tipo y patrón, comprobadas con datos sintéticos. No se
persiste fuente en PostgreSQL. En el modo inteligente para fixtures, el
contenido de fragmentos se transmite al proveedor y puede quedar en el historial
de OpenCode. La detección de secretos es heurística. No se registraron
credenciales ni se transfirió código empresarial.

### K. Escáner determinista

Recorrido acotado de archivos, extensiones, directorios, manifiestos, lockfiles,
infraestructura y señales de Git, agentes, skills y MCP. No ejecuta código,
gestores, hooks ni peticiones de red. Huella limitada al subconjunto inventariado.

### L. Detección de tecnologías

Detectores componibles por extensiones y manifiestos (Node, PHP, Python, JVM,
Go, Rust, Ruby, C#, Dart, Swift e infraestructura, entre otros). Dependencias
de `package.json` y versiones declaradas acotadas, sin declarar instalaciones.
No hay resolución general de lockfiles ni validación de runtimes.

### M. Análisis universal

Fixtures de PHP, TypeScript/Node/Express, frontend, Python, Java, móvil,
librería, Terraform, tecnología desconocida, sin Git y vacío. Se probaron
secretos ficticios, binario, límites, instrucciones no confiables, agentes/skills
y junction. Los resultados de un fixture no certifican todos los stacks.

Ejemplo **determinista**: fixture Express → `COMPLETED`, verificación
`NOT_APPLICABLE`, Express declarado `5.1.0` en `package.json`, TypeScript por
`src/server.ts`, sin arquitectura comprobada. Un fixture vacío no produjo
tecnologías ni candidatos arquitectónicos.

### N. Project Analyst

Recibe fragmentos acotados, devuelve hallazgos estructurados y referencias de
evidencia. La aplicación persiste su respuesta. El probe real no llegó a
producir hallazgos debido al 429.

### O. Project Verifier

Consulta hallazgos persistidos y contrasta evidencias en una sesión
independiente. El Worker rechaza referencias inexistentes y exige cobertura
para permitir propuestas. Se admite una corrección en el camino actual.

### P. Agent Architect

Sesión independiente y propuestas condicionadas al veredicto y a las
referencias verificadas. No se ejecutan ni se instalan propuestas.

### Q. Blackboard

PostgreSQL conserva inventario, evidencias, reportes por rol, verificación,
correcciones, recomendaciones, eventos y checkpoints. El Worker es el autor de
las escrituras. No se usa Blackboard de archivos como mecanismo de coordinación.

### R. Worker y coordinación

`apps/worker`, PostgreSQL, reclamación transaccional con advisory lock, dos
leases vigentes máximo y un trabajo activo por proyecto. Lease de 30 segundos
con renovación periódica. Un proceso ejecuta un trabajo a la vez.

### S. Persistencia y migraciones

`20261202211257_project_analyzer`, `20261202233000_analysis_active_job` y
`20261202233100_analysis_provider_pause` aplicadas en desarrollo y `_test`.
Persisten máquina, ubicación, grant, ejecución, historial, evidencia, hallazgos,
eventos, sesiones, propuestas y confirmaciones. No hubo resets ni borrado de
volúmenes. Los informes anteriores se preservaron.

### T. Estados y checkpoints

`PENDING`, `RUNNING`, `COMPLETED`, `PARTIAL`, `FAILED`, `CANCELLED`, `BLOCKED`.
Etapas reales de validación, escaneo, interpretación, verificación, corrección,
propuesta y cierre. No hay porcentajes ficticios.

### U. Cancelación y recuperación

Cancelación inmediata de pendientes y señal para activos; el Worker consulta
permisos y estado entre operaciones, y solicita interrupción de su sesión. La
integración comprueba que una respuesta tardía no reemplaza un estado terminal.
Recuperación con lease vencido y tope de tres intentos. No se recupera todavía
cada etapa sin repetir escaneo ni se persiste confirmación fiable de toda
interrupción de OpenCode.

### V. Propuestas de agentes y skills

Resultado **simulado** del fixture Express: subagente `express-reviewer`
(revisor opcional de convenciones) y skill personalizada `review-express`,
ambos referencian evidencia del fixture. No hubo ejemplo real de un agente
principal, subagente o skill generado por IA; no se compararon dos arquitecturas
mediante el modelo. Los esquemas permiten agentes principales y subagentes.

### W. Clasificación declarada, detectada y confirmada

Los datos declarados permanecen en Project, las detecciones en el informe
versionado y la confirmación en una fila asociada a usuario, versión y fecha.
La confirmación no sobrescribe la declaración.

### X. Pantallas y experiencia de usuario

Detalle de proyecto con ubicación, autorización, comandos, modo e historial.
Detalle de análisis con etapa, estado, resultados, evidencia, eventos,
recomendaciones, cancelación, nueva ejecución y confirmación. Aún no se
presentan todas las categorías analíticas como secciones especializadas.

### Y. APIs y autorización

Bajo `/api/projects/[projectId]`: `GET|POST|DELETE /access`,
`GET|POST /analyses`, `GET /analyses/[analysisId]`,
`POST /analyses/[analysisId]/cancel` y `POST /analyses/[analysisId]/confirm`.
Las mutaciones del Analyzer verifican origen local. Los endpoints no conceden
acceso al disco. La API de lectura no serializa tokens de lease ni IDs de sesión.

### Z. Pruebas de regresión

Se conservaron las suites de las fases anteriores. El detalle del proyecto
incorpora historial y el escaneo no forma parte del request web.

### AA. Pruebas unitarias

Inventario determinista, formatos Windows, exclusión por patrones y nombres,
junction, límites, identidad, fixtures representativos y clasificación de
errores estructurados 401/429 del adaptador.

### AB. Pruebas de integración

PostgreSQL `_test`: roles, reclamación, recuperación, resultado tardío,
aislamiento, flujo inteligente simulado, duplicados, revocación y pausa
persistente ante un 429 simulado.

### AC. Pruebas HTTP

Regresión de autenticación, aislamiento y render SSR; nuevas comprobaciones
de sesión, pertenencia y origen de mutaciones del Analyzer.

### AD. Pruebas Playwright

Chromium local, base `_test`, autenticación real con cuentas ficticias,
registro web, autorización local, Worker no simulado para inventario, informe,
confirmación e historial. La selección persistente y las restricciones MEMBER
se verifican vía API con la sesión del navegador. La navegación visual de
MEMBER al detalle devolvió un error y queda pendiente de diagnóstico. Las
propuestas inteligentes se cubren por integración simulada.

### AE. Pruebas de seguridad

Se probaron aislamiento, origen, OWNER/MEMBER, exclusión de material sensible,
junction, traversal, límites, no ejecución de instrucciones, duplicados,
revocación, recuperación y decisión ante 429. No se certificaron ACL/TOCTOU
para repositorios reales, otras clases de reparse point, todos los cambios
concurrentes de ruta/membresía ni todas las cancelaciones de OpenCode.

### AF. Probes reales de inteligencia artificial

Probe explícito en fixture sintético y PostgreSQL de pruebas: **fallido**, código
1. Una solicitud enviada al motor, cero correcciones, verificación pendiente.
`session.context` confirmó `provider.free-limit` con `429`. La primera versión
registró `FAILED/ANALYSIS_ERROR`; luego se ajustó el adaptador y se verificó la
pausa con un 429 simulado. No se reiteró el consumo del proveedor.

### AG. Evidencia de sesiones independientes

| Rol | ID emitido por OpenCode | Evidencia |
|---|---|---|
| Analyst | `ses_dc6aec457ffe2CcEPQ9xshxfyj` | `session.context` identificó agente y error 429 |
| Verifier | `ses_dc6aec400ffeh3IzgRuissoDMo` | creada y registrada; no recibió prompt |
| Architect | `ses_dc6aec3f8ffe12SE8L1t1WjHCo` | creada y registrada; no recibió prompt |

La creación de tres sesiones no demuestra tres generaciones.

### AH. Typecheck, lint y build

Resultados de la validación del 2 de diciembre de 2026:

| Comando | Código | Resultado |
|---|---:|---|
| `docker compose config --quiet` / `docker compose up -d --wait` | 0 | 2 servicios saludables, loopback |
| `npm run db:generate` / `prisma validate` | 0 | Cliente 7.10.1 y esquema válido |
| `npm run db:migrate` / `npm run db:migrate:test` | 0 | 5 migraciones versionadas, sin reset |
| `npm run db:check:test` | 0 | Base `multi_agent_platform_test` validada |
| `npm run typecheck` | 0 | Raíz, web, database y Worker |
| `npm run lint` | 0 | Web sin errores |
| `npm test` | 0 | 90 aprobadas, 0 fallidas, 0 omitidas |
| `npm run test:integration` | 0 | 18 aprobadas, 0 fallidas, 0 omitidas |
| `npm run build` | 0 | 28 rutas |
| `npm run test:http` | 0 | 11 aprobadas, 0 fallidas, 0 omitidas |
| `npm run test:e2e` | 0 | 1 escenario aprobado con el alcance indicado en AD |
| `npm audit` | 1 | 3 entradas altas de la misma cadena Prisma |
| `git diff --check` | 0 | Sin errores de whitespace en el diff |
| Probe real explícito | 1 | `429` tras una solicitud |

Duración de la última ejecución secuencial: typecheck 12,806 s; lint 4,504 s;
unitarias 1,480 s; integración 2,928 s; build 10,266 s; HTTP 5,573 s;
Playwright 12,375 s. Git solo emitió avisos de conversión LF/CRLF.

ESLint se ejecutó además sobre el Worker, escáner y CLI desde la raíz usando
la configuración web: código 0 con un aviso de detección de directorio Pages
propio de esa invocación fuera del Workspace web.

### AI. Archivos creados y modificados

`packages/project-analyzer/`, `apps/worker/`, `scripts/phase-03/`,
`packages/database/prisma/`, rutas/componentes/servicios web del Analyzer,
configuración de roles OpenCode, `sandbox/analyzer-fixtures/`,
`sandbox/analyzer-runtime/`, suites Vitest/Playwright, `AGENTS.md`, `README.md`,
visión y arquitectura de Fase 03.

### AJ. Comandos de reproducción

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
npx playwright install chromium
npm run test:e2e
npm audit
git diff --check
```

Operación local: `npm run machine:register`, `npm run dev`, `npm run worker`,
`npm run access:authorize -- --project ID`, `npm run access:revoke -- --project ID`.
El README indica cómo verificar sin conceder acceso y ejecutar el probe real.

### AK. Problemas encontrados

La primera ejecución de integración falló por importar el digest desde el
paquete equivocado; se corrigió. Playwright encontró dos indicadores `PENDING`;
se etiquetó de forma accesible el estado de ejecución. Al correr integración y
Playwright en paralelo, la prueba de reclamación tomó un trabajo de otra fixture;
se acotó la reclamación de integración por máquina. El recorrido ampliado
expuso un error al renderizar el detalle de MEMBER tras elegir Workspace; las
operaciones equivalentes de selección y lectura por API aprobaron. Las
repeticiones rápidas de navegador comparten IP; la suite mantiene los límites
de Better Auth en memoria solo para su proceso y su base `_test`. El 429 del proveedor
llegó dentro del contexto de sesión y exigió reconocer el estado estructurado.

### AL. Decisiones técnicas

Permiso del operador local en lugar de aprobación HTTP, acceso restringido a
fixtures, PostgreSQL como cola, inventario sin IA, roles sin herramientas y
persistencia de metadatos en lugar de código fuente.

### AM. Criterios de aceptación

Implementados para fixtures: identidad, verificación/autorización/revocación,
escáner, detectores, modo local, historial, Worker, pizarra, UI y propuestas
simuladas. Pendientes: prueba real completa de tres roles, endurecimiento de
filesystem para repositorios reales, cobertura integral de escenarios adversos,
recuperación por etapas sin repetir escaneo y cancelación real confirmada.

### AN. Limitaciones y riesgos

Sin aislamiento de SO, sin RLS; frontera de confianza en operador, base local
y fixtures. Sin clasificación exhaustiva, candidato relacional completo o
versiones resueltas universalmente. Sin limpieza automática de artefactos
históricos. No hay autorización de exposición pública.

### AO. Recomendaciones para Fase 04

No iniciar Fase 04. Primero validar lectura confinada en Windows, recuperar el
servicio de IA mediante autorización local y obtener evidencia real del flujo
completo, incluyendo cancelación, antes de usar repositorios reales.

### AP. Estado final

**PARCIAL.** Los repositorios reales permanecen bloqueados. No se inició la
Fase 04 ni se accedió o modificó ningún repositorio empresarial.
