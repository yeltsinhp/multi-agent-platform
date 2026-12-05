# Fase 04 — Universal Ecosystem Analyzer

Fecha: 2026-12-03. Alcance: desarrollo local, fixtures y datos autorizados.

### A. Resumen ejecutivo

Se implementaron ecosistemas, dependencias dirigidas, contratos estáticos,
impacto, grafo React Flow e historial. Los probes reales completaron dos
ecosistemas distintos y un informe de impacto con GPT-6.2 Sol; utilizaron 9
de los 12 prompts autorizados. Los veredictos técnicos dejaron todas las
relaciones publicadas pendientes de revisión humana.

### B. Estado inicial y regresión

Git ya contenía cambios de fases anteriores y se conservaron. Docker dev
y test estaban saludables. La línea base fresca pasó con 109 unitarias,
27 de integración, 11 HTTP, un escenario Chromium, typecheck, lint y build;
un caso de symlink se omitió por `EPERM`. Se revisaron los siete JSON de
03.3. Las cuatro recomendaciones referencian evidencia válida. B contiene
el export de recomendaciones persistidas en PostgreSQL; A acredita el
resultado mediante sesiones propias recuperadas tras el probe y limpieza de
la fixture. No se presentó la reconstrucción de A como un export de Prisma.

### C. Stack y versiones

Node.js 24.14.0, npm 11.9.0, TypeScript 5.9.3, Next.js 16.4.6, React
19.3.1, React Flow `@xyflow/react` 13.0.3, PostgreSQL 18.6, Prisma 7.10.1,
Better Auth 1.7.29, Zod 4.6.7, OpenCode y SDK 2.4.3, Vitest 4.1.12 y
Playwright 1.65.2. Se consultaron la [guía oficial de React Flow](https://reactflow.dev/learn)
y los peers publicados (React y React DOM `>=18`) antes de instalar la
versión exacta en el Workspace web.

### D. Arquitectura implementada

Next.js autoriza y encola; PostgreSQL conserva el estado del producto y del
trabajo; el Worker existente ejecuta. `packages/ecosystem-analyzer` contiene
algoritmos puros y contratos Zod. La integración con OpenCode queda detrás
del adaptador existente. Véase la [arquitectura](../architecture/phase-04-ecosystem-analyzer.md).

### E. Modelo Ecosystem

`Ecosystem` tiene Workspace, creador, nombre, slug único dentro del Workspace,
descripción, propósito, estado, fechas y versión del grafo. Se puede crear
vacío. Archivarlo no archiva ni elimina sus proyectos.

### F. Asociación de proyectos

`EcosystemNode(PROJECT)` referencia el proyecto registrado mediante FK compuesta.
Un proyecto puede estar en varios ecosistemas del Workspace. Retirar conserva
el nodo lógico, marca sus relaciones incidentes obsoletas y preserva el historial;
las aristas retiradas no vuelven a participar automáticamente al reasociar.

### G. Sistemas externos

`ExternalSystem` y `EcosystemNode(EXTERNAL)` separan identidad externa y
proyecto registrado. Admiten editar, archivar y una categoría abierta.
El endpoint es un origen HTTP(S) opcional. Se rechazan credenciales, parámetros,
fragmentos y rutas. El producto no realiza solicitudes al origen.

### H. Modelo del grafo

`EcosystemDependency` apunta a dos nodos por FKs del mismo Workspace y
ecosistema. `A → B` significa «A consume o depende de B». Las relaciones y
nodos pueden coexistir en topologías desconectadas o cíclicas.

### I. Clasificación de dependencias

Tipo libre normalizado, alcance libre opcional. REST, GraphQL, gRPC, paquetes
y eventos aparecen en los datos reales de la fase. Una dependencia declarada
no establece instalación o ejecución.

### J. Procedencia, estados y confirmaciones

Declaración y detección son fuentes; pendiente, confirmada y rechazada son
revisiones, con vigencia aparte. El OWNER confirma o rechaza; cada revisión
conserva actor, fecha, versión y snapshot. El Worker no modifica relaciones
declaradas, confirmadas o rechazadas. Puede actualizar una detección pendiente
obsoleta con nueva evidencia, dejando revisión histórica.

### K. Evidencias

Una referencia guarda ID, proyecto, análisis, archivo, digest, tipo,
observación estática y limitación. El Worker valida pertenencia y dirección
contra candidatos derivados del snapshot, sin permitir que el modelo agregue
IDs. Las evidencias de una versión anterior se conservan.

### L. Contratos

Protocolo, operación, ruta, solicitud, respuesta y versión opcionales.
La comparación usa consumo/provisión del mismo servicio y operación.
Se distingue entre contrato declarado, detectado y revisado por OWNER.
Las dos referencias externas reales conservan compatibilidad desconocida.
Una arista conserva un contrato corriente por par/tipo; contratos adicionales
e incompatibilidades permanecen en el informe. No hay pruebas de runtime.

### M. Integración con Project Analyzer

Consume los últimos informes terminales vigentes, con versiones, huellas,
clasificación, tecnologías, estructura, hallazgos aprobados, recomendaciones
e índice de evidencias. Un adaptador opcional detecta contratos estructurados
en el inventario existente. Los ocho informes de los probes finales se
produjeron por el Project Analyzer determinista de archivos sintéticos; los
artefactos históricos de 03.3 no contienen observaciones de estas topologías
y no se reencolaron ni se presentaron como informes de Fase 04.

### N. Algoritmos deterministas

Adyacencia directa/inversa, dependencias directas/transitivas, componentes
débiles, nodos aislados, SCC, orden topológico para DAG, BFS y caminos simples
acotados. La visita estructural es `O(V+E)`. Límites: 200 nodos, 1.000
aristas, 16 saltos, 100 caminos por objetivo y hasta ocho objetivos.

### O. Ecosystem Analyst

Rol interno OpenCode. Interpreta evidencias minimizadas, copia las claves de
candidatos estructurales y aporta confianza, descripción, incertidumbres y
hallazgos. No conecta por coincidencia de nombre.

### P. Dependency Verifier

Sesión independiente. Recibe propuestas leídas de PostgreSQL y sus evidencias.
Devuelve un veredicto por propuesta. La plataforma valida índices, pertenencia,
contratos y coherencia. `legacySlice` se rechazó en B y quedó en el informe,
sin arista. Las correcciones se conservan como información del verificador.

### Q. Impact Analyst

Sesión propia. Clasifica posibles modificaciones, inspección, validación de
contrato, pruebas, impacto desconocido o ausencia de impacto identificado.
El objetivo y los consumidores los determina el grafo. No ejecuta cambios.

### R. Análisis de impacto

Cambiar la respuesta `Availability` de `GET /availability` en Adaptador de
inventario afectó hipotéticamente a Backend catálogo (distancia 1) y
Frontend catálogo (distancia 2) en alcance ampliado. No había aristas
confirmadas por OWNER en el probe. El backend requiere inspección, posible
adaptación, validación y pruebas. El frontend requiere validar `GET /books`
y probar el flujo si el efecto se propaga. No se identificó impacto sobre
Planificador independiente ni sobre Inventario externo.

### S. Blackboard

`EcosystemAnalysis` contiene objetivo, modo, alcance, snapshot, resultado,
checkpoint por rol y eventos de ejecución. Los roles no acceden a PostgreSQL.
El orquestador persiste propuestas antes de verificar y registra modelo
solicitado/resuelto, respuesta cuando es observable y sesiones.

### T. Worker y concurrencia

Se extendió el candado de reclamación PostgreSQL existente para contar
Project, Ecosystem e Impact en las mismas dos plazas, incluso con varios
Workers. La identidad del trabajo considera solicitud y snapshot canónicos;
un índice único parcial protege entradas activas equivalentes.

### U. Cancelación y recuperación

Renovación, reconciliación, reuso de checkpoint, descarte de resultados
tardíos y chequeos de entrada/permiso antes de publicar. Se reutilizó la
interrupción acotada y comprobada de sesiones propias de 03.3. La nueva
integración de cancelación, lease vencido, reanudación y `429` se comprobó
con motor simulado y PostgreSQL real `_test`; el probe real nuevo probó
leases renovados y liberados al completar. No hubo una nueva cancelación
con IA real de Fase 04.

### V. ModelResolver

El catálogo contextual contenía 48 entradas al seleccionar explícitamente
`openai/gpt-6.2-sol`; el SDK lo resolvió sin generación de diagnóstico.
La selección sin parámetro de entorno explícito observada en la auditoría era
distinta, por lo que se usó la selección autorizada en las pruebas. No hay
modelo fijo en el dominio ni fallback silencioso. La máquina conserva la pausa
y Retry-After ante `401`/`429`. No se levantó ninguna pausa real.

### W. Persistencia y migraciones

`20261203230000_ecosystem_analyzer` agrega seis tablas, claves compuestas,
checks e índices, sin eliminar ni modificar datos anteriores. Se aplicó
por separado en PostgreSQL dev (`55432`) y `_test` (`55433`); ocho migraciones
en ambos entornos.

### X. Versionado e historial

Se conserva el snapshot de entrada, versión del grafo y versiones/huellas
de informes. La vista indica posible obsolescencia cuando cambian informes,
nodos o versión de grafo. Las revisiones de relaciones son append-only desde
la aplicación. Las aristas no se recrean para maquillar informes previos.

### Y. Pantallas implementadas

Navegación, listado, alta, detalle editable por OWNER, asociaciones,
externos, dependencias, grafo, análisis, impacto e historial. Las operaciones
largas se encolan y su estado se actualiza desde la pantalla del informe.

### Z. React Flow

Flechas, movimiento de nodos, paneo, zoom, fit view, minimapa, filtros por
tipo, selección con detalle, etiquetas de ciclo/aislado y resaltado directo
y transitivo. El estado se comunica con texto y patrón, además de color.
Las posiciones son efímeras.

### AA. Rutas y endpoints

- UI: `/dashboard/ecosystems`, `/dashboard/ecosystems/new`,
  `/dashboard/ecosystems/:id`, `/dashboard/ecosystems/:id/analyses/:analysisId`.
  Edición, grafo, análisis, impacto e historial se agrupan en el detalle.
- API: `GET|POST /api/ecosystems?workspaceId=…`,
  `GET|POST /api/ecosystems/:id`,
  `GET /api/ecosystems/:id/analyses/:analysisId`.
  `POST` de detalle usa comandos tipados, incluidos `cancel` y `resume`.

### AB. Roles y seguridad multi-tenant

OWNER muta y MEMBER consulta. Se comprueban sesión, origen para mutaciones,
membresía, estado, pertenencia e IDs. FKs compuestas complementan la
autorización de aplicación. No hay RLS.

### AC. Ecosistema sintético A

Análisis `cmx86578n000yykw3q65zzzcn`: cinco nodos, tres detecciones.

```text
Frontend catálogo → Backend catálogo → Adaptador de inventario → Inventario externo
Planificador independiente (aislado)
```

Contratos `/books`, `/availability` y `/stock`. `GET /debug` era ambiguo y
no creó ninguna conexión.

### AD. Ecosistema sintético B

Análisis `cmx865s410023ykw3hbb93ic2`: cinco nodos, cinco detecciones.

```text
Aplicación móvil ──gRPC────────→ Servicio Python ──GraphQL slice──→ Servicio de datos
        │                              ├─────────eventos───────→ Mensajería externa
        └──paquete──→ Librería de formatos ←──paquete───────────┘
```

`legacySlice`: consumidor `LegacySlice v1`, proveedor `SliceV2 v2`; una
propuesta rechazada y trazada, sin arista.

### AE. Pruebas reales de inteligencia artificial

La primera corrida aprobó dos aristas internas de A y no vinculó el externo.
En B venció el lease del harness antes de publicar el veredicto. Se preservaron
los exportes de ambos intentos, se añadió la referencia opaca de servicio al
payload y se renovó el lease en el harness como ya hacía el Worker operativo.
La segunda corrida aprobó A, B y C. No se ejecutaron aplicaciones de los
fixtures ni tráfico a los sistemas externos. El harness usó PostgreSQL `_test`
e identidades sintéticas; no había `.local/machine.json` en desarrollo.

### AF. Identificadores de sesiones

| Probe final | Rol | Sesión |
|---|---|---|
| A | Analyst | `ses_dc1d2d59fffeQFLPW64D42NTH1` |
| A | Verifier | `ses_dc1d28d24ffeTSZ2jtrPajOris` |
| B | Analyst | `ses_dc1d26c28ffejnLEHo9ctMh7KR` |
| B | Verifier | `ses_dc1d1fa08ffeqvb8AhnlQ1AOvd` |
| C | Impact Analyst | `ses_dc1d1caccffeWzsp1Gei6iZNs8` |

En las cinco sesiones finales se observó `openai/gpt-6.2-sol`. Las cuatro
sesiones iniciales se conservan en `previousAttempt` de A y B; el veredicto
final inicial de B no se persistió.

### AG. Presupuesto de invocaciones

Primera corrida: A 2, B 2. Corrección: A 2, B 2, impacto 1. Total **9/12**,
una generación a la vez, sin diagnóstico nuevo ni `401`/`429`. Cero eventos
`session.retry.scheduled` en nueve logs consultados. El contador no demuestra
el número de solicitudes HTTP internas del proveedor.

### AH. Comparación de ecosistemas

A muestra una cadena de servicios HTTP con un nodo aislado. B ramifica hacia
una biblioteca compartida, un contrato de datos y eventos externos. El
analizador no utiliza nombres de estos fixtures ni exige conectar todos los nodos.

### AI. Pruebas unitarias

115 aprobadas y 1 omitida por `EPERM` en Windows. Se añadieron casos para vacío, único, aislados, caminos múltiples, dirección,
ciclos, topología, límites, alcance, consentimiento y validación de contratos.

### AJ. Pruebas de integración

36 aprobadas. PostgreSQL `_test`: FKs tenant-scoped, altas, asociaciones, edición, archivo,
URLs, revisiones, detecciones, invalidación, cancelación, rechazo de respuestas
incoherentes, revocación, reuso de checkpoint, `429`, leases y límite global.
Las respuestas simuladas se ejecutan exclusivamente en la suite.

### AK. Pruebas HTTP

12 aprobadas. Autenticación, validación de origen, mass assignment, flujo OWNER, consulta
MEMBER, creación/confirmación/rechazo, historial y rechazo cross-workspace.

### AL. Pruebas Playwright

2 escenarios Chromium aprobados. El escenario nuevo conduce OWNER por alta, asociación, sistema externo,
relación, grafo e impacto determinista; MEMBER consulta el grafo y el informe.
El escenario de Project Analyzer se conserva.

### AM. Typecheck, lint y build

Validación fresca, sin generación de modelos en las suites normales:

| Comando | Código | Resultado |
|---|---:|---|
| `docker compose up -d --wait` | 0 | Dev y `_test` saludables |
| `npm run db:check:test` | 0 | Guard `_test` validado (1,3 s) |
| `npm run db:generate` | 0 | Prisma 7.10.1 (2,3 s) |
| `npm run db:migrate` / `npm run db:migrate:test` | 0 / 0 | 8 migraciones en cada base (1,9 / 2,3 s) |
| `npm run typecheck` | 0 | Raíz, database, web y worker (17,2 s) |
| `npm run lint` | 0 | ESLint aprobado (4,8 s) |
| `npm test` | 0 | 115 aprobadas, 1 omitida (1,8 s) |
| `npm run test:integration` | 0 | 36 aprobadas (13,6 s) |
| `npm run build` | 0 | App Router compilado (10,1 s) |
| `npm run test:http` | 0 | 12 aprobadas (5,6 s) |
| `npm run test:e2e` | 0 | 2 escenarios Chromium (17,4 s) |
| `npm exec -- tsx scripts/phase-04/verify-evidence.ts` | 0 | Topologías, evidencias, ciclos e impacto verificados |
| `git diff --check` | 0 | Sin errores |

La instalación inicial ya resolvía ESLint 10.16.0 desde `apps/web`, con
9.39.5 en el manifiesto y en la raíz. Además del script de la suite,
`node ../../node_modules/eslint/bin/eslint.js .` desde `apps/web` pasó
también con 9.39.5. No se cambió el manifiesto de ESLint.

### AN. Auditoría de dependencias

`npm audit --json` (código 1): tres altas en una sola cadena,
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`,
`GHSA-7589-6fvf-x4pw` / `CVE-2026-121707`. El registro ofrece Effect
posterior al rango afectado (`<=3.22.0`), pero Prisma 7.10.1 fija 3.20.0 y
es la última versión estable de la rama 7 consultada. La sugerencia automática
de npm baja a Prisma 6.12.0 y no es una corrección compatible. No se
aplicaron downgrade ni override. Excepción solo para desarrollo local.

### AO. Archivos creados y modificados

- Nuevo: `packages/ecosystem-analyzer/`, `packages/database/src/ecosystem-snapshot.ts`,
  migración, `apps/worker/src/ecosystem-runner.ts`, servicio web, páginas,
  endpoints y componentes `ecosystem-*`.
- Extendido: esquema Prisma, Project Analyzer, Worker y cola, contrato
  OpenCode, `opencode.jsonc`, navegación, manifests npm, lockfile y limpieza
  del harness HTTP.
- Pruebas y operación: `tests/fixtures/ecosystem.ts`, `tests/unit/ecosystem-graph.test.ts`,
  `tests/integration/ecosystem-worker.test.ts`, escenarios HTTP/Chromium,
  `sandbox/analyzer-fixtures/eco-*`, `scripts/phase-04/`.
- Documentación: `AGENTS.md`, `README.md`, `product-vision.md`, arquitectura
  y este informe.

### AP. Artefactos

1. [Ecosistema A](../../artifacts/phase-04-ecosystem-a-evidence.json).
2. [Ecosistema B](../../artifacts/phase-04-ecosystem-b-evidence.json).
3. [Verificación](../../artifacts/phase-04-dependency-verification.json).
4. [Impacto](../../artifacts/phase-04-impact-evidence.json).
5. [Grafo](../../artifacts/phase-04-graph-validation.json).
6. [Worker](../../artifacts/phase-04-worker-evidence.json).
7. [Presupuesto](../../artifacts/phase-04-prompt-budget.json).

Los JSON son locales e ignorados por Git. Los exportes del probe reflejan el
estado persistido antes de limpiar las identidades sintéticas de `_test`.
Los artefactos de 03.3 se conservaron.

### AQ. Comandos de reproducción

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
npm exec -- tsx scripts/phase-04/verify-evidence.ts
npm audit --json
git diff --check
```

En desarrollo local, `npm run worker` reclama de la cola común. El probe
consumió modelo con `MAP_REAL_ECOSYSTEM_PROBE=1`,
`OPENCODE_MODEL` seleccionado por el operador y `npm run probe:ecosystem --
--confirm`. `--retry-incomplete` permitió una única corrección acotada y
preservó el resultado previo. Los artefactos protegen contra repetir los
probes por accidente.

### AR. Problemas encontrados

El primer payload omitía la clave que vinculaba la observación estática a
un externo. El primer harness dejó vencer un lease. Ambas causas se
corrigieron antes de completar la validación real. Se resolvió el import ESM
de TypeScript para Turbopack, y las pruebas corregidas usan un proyecto
activo propio y revocaciones consistentes con los checks SQL. La deprecación
de `pg` en pruebas se conserva como observación.

### AS. Decisiones técnicas

Se reutiliza el pipeline seguro de informes, cola y sesiones. La correlación
estructurada tiene límites explícitos y el modelo interpreta/verifica dentro
de ellos. Los contratos con coincidencias ambiguas no se promueven por
inferencia libre. La confirmación humana conserva fuente y evidencia.

### AT. Criterios de aceptación

| Criterio | Clasificación |
|---|---|
| Gestión, proyectos, externos, contratos, evidencias y revisión humana | APROBADO |
| Grafo dirigido, ciclos e impacto determinista y semántico | APROBADO |
| Tres roles reales, dos topologías, nodo aislado y contrato rechazado | APROBADO |
| Blackboard, Worker, concurrencia global, lease, recuperación y cancelación (cobertura en U) | APROBADO |
| Seguridad OWNER/MEMBER, historial y aislamiento cross-workspace | APROBADO |
| Interfaz React Flow e impacto, Playwright, typecheck, ESLint y build | APROBADO |
| Migración integrada, artefactos verificados y documentación | APROBADO |
| Regresión Fase 03.3 funcional sobre fixtures | APROBADO |
| Cancelación real específicamente del trabajo Ecosystem | NO EJECUTADO; reutilización de la evidencia de 03.3 y prueba simulada de integración |
| Filtro físico Windows para repositorios reales | BLOQUEADO |
| Auditoría Prisma dentro del alcance local | LIMITACIÓN ACEPTADA |

### AU. Limitaciones de seguridad

Repositorios reales bloqueados por TOCTOU, reparse points Windows no
certificados, symlinks con `EPERM` y falta de aislamiento de SO. Los
permisos de OpenCode y las FKs no equivalen a aislamiento físico ni a RLS.
No se habilitó despliegue público.

### AV. Recomendaciones para Fase 05

Revisar la evidencia de Fase 04 antes de autorizar otro alcance. La
autorización de acceso a repositorios reales sigue siendo una decisión
separada; requiere validar aislamiento y resolver la excepción de Prisma
antes de un despliegue público.

### AW. Estado final

**COMPLETADA funcionalmente sobre fixtures**, pendiente de revisión del
usuario. No se inició Fase 05. El acceso a repositorios reales y la
autorización productiva siguen bloqueados.
