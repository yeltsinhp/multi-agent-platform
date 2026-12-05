# Fase 05 — Universal Agent Manager y Skill Manager

### A. Resumen ejecutivo

Gestión privada de especialistas y skills, publicación inmutable, equipos por
proyecto, delegaciones declarativas, materialización y exportación confinada.
OpenCode reconoció los artefactos sintéticos, cargó una skill con evidencia
de contexto y ejecutó una delegación con una sesión hija comprobada.

### B. Estado inicial y regresión

Se inspeccionaron Git, arquitectura, informes, pruebas, schema y artefactos
03.3 y 04. Los cambios anteriores estaban en el árbol de trabajo y se
conservaron. Línea base fresca: 115 unitarias aprobadas, una omitida, 36
integración, 12 HTTP, dos Chromium, typecheck, ESLint, build, ocho migraciones
y `git diff --check`. Los contenedores estaban saludables. La identidad
de Worker de desarrollo no estaba registrada; los probes no usaron una
identidad ni datos de desarrollo.

### C. Stack y versiones

Node 24.14.0, npm 11.9.0, TypeScript 5.9.3, Next.js 16.4.6, React 19.3.1,
Better Auth 1.7.29, PostgreSQL 18.6, Prisma 7.10.1, Zod 4.6.7, OpenCode y SDK
2.4.3, React Flow 13.0.3, Vitest 4.1.12 y Playwright 1.65.2. Sin dependencias
nuevas. Se consultaron [agents](https://opencode.ai/docs/agents),
[skills](https://opencode.ai/docs/skills), [config](https://opencode.ai/docs/config)
y la [API](https://opencode.ai/docs/api), contrastadas con los tipos del SDK.

### D. Arquitectura implementada

Next.js y Better Auth gestionan acceso, Prisma y PostgreSQL resuelven
identidad y persistencia, `packages/core` contiene el compilador y escritor
confinado. Se conservan Worker, Blackboard, modelo y flujos anteriores.

### E. Modelo de agentes

`SpecialistDefinition` guarda identidad, tipo, estado, procedencia, creador
y alcance. `SpecialistVersion` guarda instrucciones, objetivo, descripción,
responsabilidades, restricciones, capacidades, modelo, resumen de cambio y digest.

### F. Modelo de subagentes

Tipos `PRIMARY`, `SUBAGENT` y `BOTH` con modos V2 `primary`, `subagent` y
`all`. `SKILL` representa conocimiento y no constituye un agente. Los roles
internos no entran al catálogo editable.

### G. Asignación de agentes a proyectos

`SpecialistAssignment` fija una versión publicada. La definición puede
reutilizarse dentro de su alcance. Retirar equivale a deshabilitar. El pin
puede actualizarse explícitamente; los cambios invalidan delegaciones afectadas.

### H. Versionado de agentes

Borrador, edición, publicación y restauración agregan filas. Se conserva
autor, fecha y digest. PostgreSQL rechaza actualizaciones de versiones con
trigger. La UI permite examinar contenido anterior; no ofrece diff visual.

### I. Materialización de recomendaciones

Individual o por selección, con edición previa y opción de reutilización.
Clave única por Workspace, informe y referencia. Conserva origen, propuesta,
evidencias, usuario y fecha. No publica automáticamente y rechaza nuevos
intentos sobre informes obsoletos.

### J. Reutilización de agentes existentes

Se leen indicadores del informe individual, no el repositorio desde la
biblioteca. Se amplió la captura de indicadores a `.opencode/agents/*.md`
dentro del escáner autorizado. Cuando solo hay una ruta se presenta como
indicio y el borrador no contiene instrucciones inventadas.

### K. Creación de agentes personalizados

Formulario libre, sin catálogo de profesiones, tecnología ni equipos
obligatorios. La configuración se puede duplicar conservando el alcance.

### L. Delegaciones

`SpecialistDelegation` conserva origen, destino, propósito, restricciones y
estado. Se rechazan ciclos, más de dos saltos, autorreferencias, versiones no
vigentes y solicitudes superiores a las del delegador. El grafo administrativo
es declarativo.

### M. Modelo de skills

Definiciones `SKILL` de Workspace o proyecto, con categoría abierta,
procedencia y licencia declarada. Una skill de proyecto no se promociona
automáticamente a Workspace.

### N. Versionado de skills

La publicación es inmutable. Las asignaciones fijan versiones y una nueva
no actualiza las existentes. Se revisan y cambian desde el equipo.

### O. Asignación de skills

`SpecialistSkillLink` fija la versión, orden y estado para un agente asignado
a proyecto. Admite múltiples skills, reutilización compatible y retiro.

### P. Biblioteca

Listado con búsqueda por nombre, identificador o categoría y filtros por
estado/procedencia. Muestra versiones, alcance y usos activos, con alta,
edición de borrador, duplicación, revisión y archivado.

### Q. Importaciones y referencias externas

El operador pega Markdown; el perfil admitido exige frontmatter básico
`name`/`description`. Se conserva referencia HTTPS sin credenciales,
revisión declarada y digest del contenido. No se descarga ni se instala.
La licencia de un origen externo no se presenta como verificada.

### R. Seguridad de instrucciones

El contenido se representa como texto escapado, con advertencias y revisión
explícita. La comprobación heurística ayuda a revisar; la política efectiva
se impone aparte. No se permiten sustituciones de archivos o entorno.

### S. Permisos declarados y efectivos

Los artefactos administrativos obtienen `deny` para todas las herramientas.
Ni las instrucciones ni una skill cambian esa regla. El probe de delegación
agregó una excepción sintética y exclusiva para un ID hijo, sin ampliar
herramientas del hijo ni la configuración global.

### T. ModelResolver

Heredado por defecto. Para una preferencia explícita se consulta y valida
el catálogo contextual al publicar y generar el manifiesto; rechazo cerrado,
sin fallback ni mutación global. Las pruebas CRUD no inician prompts.

### U. Compilación para OpenCode

Formato comprobado:

```json
{
  "agents": {
    "map-project-fixture-specialist": {
      "mode": "primary",
      "system": "Responde únicamente a la comprobación sintética solicitada.",
      "permissions": [{"action":"*","resource":"*","effect":"deny"}]
    },
    "map-project-fixture-assistant": {
      "mode": "subagent",
      "system": "Devuelve únicamente MAP_CHILD_VERIFIED.",
      "permissions": [{"action":"*","resource":"*","effect":"deny"}]
    }
  }
}
```

La salida completa incluye `$schema` y descripción. La skill real emitida
fue `.opencode/skills/map-fixture-marker-fbbb4e5a61/SKILL.md`:

```markdown
---
name: "Etiqueta sintética"
description: "Determina la etiqueta de control."
metadata:
  opencode/autoinvoke: false
---

La etiqueta solicitada en la prueba de control es MAP_SKILL_VERIFIED.
```

### V. Manifiesto de equipo

Registra fecha, Workspace, proyecto, pins de versiones, delegaciones,
capacidades, reglas efectivas, modelo, archivos y SHA-256. Ejemplo:
`fixture-agent v2` lleva `fixture-shared v2` y `fixture-scope v2` y puede
delegar declarativamente a `fixture-child v2`; `fixture-both v2` forma parte
del mismo equipo. La exportación exige `VALID` y escribe solo en carpeta nueva
de sandbox. `STALE` identifica cambios respecto al snapshot guardado.
Manifiesto de integración `cmx88a9kj003j6cw3uorm9fu9`, digest
`7e29be069f195cae0f3981697ba11fa1661e82b66290b0bcb596b016e6c6d3c6`.

### W. Integración con Project Analyzer

El informe enlaza al flujo de revisión con su ID. A y B de 03.3 aportaron
dos agentes principales y dos skills, con referencias válidas. Ningún
subagente fue recomendado. La captura A es una reconstrucción de sesiones;
B es un export PostgreSQL. Se materializaron en restauraciones de prueba,
sin afirmar que los análisis históricos permanecieran activos en la base.

| Fixture | Análisis histórico | Borrador de agente | Borrador de skill |
|---|---|---|---|
| A | `cmx7hz7lr0006q8w3noa469w6` | `mantenimiento-http` (`cmx88a941001d6cw3j61mf6lj`) | `revision-contrato-books` (`cmx88a94f001i6cw3sakvk8j5`) |
| B | `cmx7i1w4t0006t4w3bubny883` | `responsable-interfaz` (`cmx88a98y001z6cw3ddvd9ise`) | `verificar-dependencia-declarada` (`cmx88a99900246cw3900zfol0`) |

### X. Integración con Ecosystem Analyzer

Equipos configurados y skills junto a los nodos de proyecto autorizados.
Impacto muestra los equipos de los objetivos y consumidores alcanzados,
incluidos los proyectos sin equipo. No inicia tareas ni altera el grafo.

### Y. Interfaz Agent Manager

Biblioteca de agentes, detalle por ID, permisos, borradores, publicación,
archivo, duplicación e historial. Las versiones son visibles como secciones.

### Z. Interfaz Skill Manager

Biblioteca y detalle, alta manual e importación pegada, revisión,
publicación, categorías, ámbito, historial y uso.

### AA. Equipos por proyecto

Listado de asignaciones, versiones fijadas, skills, delegaciones, historial
de manifiestos, validación y exportación. No muestra actividad inventada.

### AB. Dashboard

Cuenta agentes configurados, principales, subagentes y habilitados; skills
publicadas y asignadas; proyectos con/sin equipo; recomendaciones pendientes.
`BOTH` suma en ambos modos. Conserva navegación, tema y diagnóstico.

### AC. Roles y autorización

OWNER muta dentro del Workspace. MEMBER consulta. El servidor valida rol,
estado, IDs, tenant, proyecto, versión y alcance; protección de origen
local para mutaciones. No se implementó RLS.

### AD. Persistencia y migraciones

Migración aditiva `20261204000100_specialist_manager` en dev y `_test`.
Tablas: `SpecialistDefinition`, `SpecialistVersion`, `SpecialistAssignment`,
`SpecialistSkillLink`, `SpecialistDelegation`, `SpecialistMaterialization`,
`SpecialistEvent` y `TeamManifest`. FKs compuestas, unicidad y trigger.

### AE. Rutas y endpoints

`/dashboard/agents`, `/dashboard/agents/:id`, `/dashboard/skills`,
`/dashboard/skills/:id`; contexto de equipo por `workspaceId` y `projectId`;
`analysisId` selecciona informe. `GET|POST /api/specialists?workspaceId=…`
y `POST /api/specialists/export?workspaceId=…`.

### AF. Fixtures

A Express/TypeScript y B React/TSX restauran datos históricos disponibles.
C reutiliza una librería sintética de Fase 04 para CRUD, equipo y manifiesto.
D tiene `revisor.md` y `SKILL.md` inventariados. E importa contenido de
riesgo como borrador. No se ejecutaron aplicaciones de los fixtures.

### AG. Validación real con OpenCode

El agente `map-project-fixture-specialist` fue reconocido, seleccionado y
ejecutado en `ses_dc1a24a7effe4xujb91tdxFEvA`. `openai/gpt-6.2-sol` fue
resuelto y observado. El resultado coincidió con la etiqueta esperada y
los archivos exportados comprobados conservaron su digest.

### AH. Evidencia de uso de skills

Activación explícita de `map-fixture-marker-fbbb4e5a61`. OpenCode devolvió
un mensaje `type: skill` con ese ID en el contexto propio, además de la
respuesta esperada. Mensaje `msg_23e5db58e001SQPbbeakZ3ysSh`.
No se infirió la carga a partir del texto del modelo.

### AI. Evidencia de delegación

Padre `ses_dc1a2400fffeKgfs792D4K6QfG`, hijo
`ses_dc1a225eaffe06RpA2Xy9HXW4E`, agente del hijo
`map-project-fixture-assistant`. La llamada `subagent`, el `parentID`,
el resultado sintético completado y la etiqueta del hijo fueron verificados.
No se observaron otras herramientas en el padre ni herramientas en el hijo.

### AJ. Presupuesto de IA

2/8 prompts propios, una delegación observada, un padre simultáneo y sin
`401`/`429`. Cero eventos de reintento devueltos; los tres logs consultados
devolvieron únicamente `log.synced`. El conteo no demuestra ausencia de
reintentos internos. La comprobación posterior consultó contextos sin prompt.

### AK. Pruebas unitarias

Compilación reproducible, rutas y permisos inválidos, interpolación y ciclos.

### AL. Pruebas de integración

PostgreSQL `_test`: materialización, idempotencia, publicación, inmutabilidad,
pins, skills, delegación, reutilización, revocación de estado/obsolescencia
y validación de modelo simulado.

### AM. Pruebas HTTP

Sesión, rol, parámetros privilegiados, modelo de comandos, referencias de
versión y cruces de Workspace. La suite no consume IA.

### AN. Pruebas Playwright

OWNER publica, asigna y exporta un equipo con dos skills y delegación;
MEMBER consulta manifiesto, equipo y biblioteca. Parte del setup del equipo
usa HTTP. El recorrido de Project Analyzer materializa desde la pantalla
del informe una recomendación controlada y enlazada a evidencia del
inventario. Los tres escenarios pasaron en la repetición final (14,6 s del
runner). Las recomendaciones históricas A/B se verificaron en integración.

### AO. Seguridad

Las configuraciones contienen `deny` predeterminado. La exportación no
acepta rutas arbitrarias. Se rechazaron manipulación de tenant e
interpolaciones. Los permisos de OpenCode no
son aislamiento de SO.

### AP. Typecheck, ESLint y Build

| Comando | Salida | Resultado |
|---|---:|---|
| `docker compose up -d --wait` | 0 | Dev y `_test` saludables |
| `npm run db:check:test` | 0 | Guard `_test` (1,1 s) |
| `npm run db:generate` | 0 | Cliente 7.10.1 (1,9 s) |
| `npm run db:migrate` / `npm run db:migrate:test` | 0 / 0 | Nueve migraciones en ambas bases (1,8 / 1,9 s) |
| `npm run typecheck` | 0 | Raíz y Workspaces (11,6 s) |
| `npm run lint` | 0 | ESLint (4,1 s) |
| `npm test` | 0 | 118 aprobadas, 1 omitida (1,3 s) |
| `npm run test:integration` | 0 | 41 aprobadas (11,7 s) |
| `npm run build` | 0 | Next.js compilado (8,2 s) |
| `npm run test:http` | 0 | 13 aprobadas (4,6 s) |
| `npm run test:e2e` | 0 | 3 escenarios Chromium (16,6 s) |
| Probe final de OpenCode | 0 | Dos prompts; se completó la evidencia con verificación posterior de contexto |
| `npm exec -- tsx scripts/phase-05/verify-evidence.ts` | 0 | 8 JSON verificados |
| `git diff --check` | 0 | Sin errores |

Se mantuvo la omisión por `EPERM` en Windows y el aviso de deprecación de
`pg` sobre consultas solapadas. HTTP y Playwright se ejecutaron después
del build, sin solaparlo.

### AQ. Auditoría de dependencias

`npm audit --json` devolvió 1: tres entradas altas en
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`,
`GHSA-7589-6fvf-x4pw` / `CVE-2026-121707`. Prisma 7.10.1 seguía siendo la
última versión estable de la rama 7 consultada. La remediación automática
propone Prisma 6.12.0 y no es compatible. Excepción solo para desarrollo.

### AR. Archivos creados y modificados

Compilador y escritor en `packages/core`, migración y schema Prisma,
servicio `apps/web/lib/server/specialists.ts`, páginas, componentes, APIs,
detector de indicadores de Project Analyzer, `scripts/phase-05/`, pruebas
unitarias, integración, HTTP y Playwright, fixtures sintéticos,
`AGENTS.md`, `README.md`, visión, arquitectura e informe.

### AS. Artefactos

- [Materialización](../../artifacts/phase-05-agent-materialization.json).
- [Versionado](../../artifacts/phase-05-agent-versioning.json).
- [Asignaciones de skills](../../artifacts/phase-05-skill-assignments.json).
- [Grafo de delegación](../../artifacts/phase-05-delegation-graph.json).
- [OpenCode](../../artifacts/phase-05-opencode-validation.json).
- [Seguridad](../../artifacts/phase-05-security-validation.json).
- [Manifiesto](../../artifacts/phase-05-team-manifest.json).
- [Presupuesto](../../artifacts/phase-05-prompt-budget.json).

### AT. Comandos de reproducción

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
npm exec -- tsx scripts/phase-05/verify-evidence.ts
npm audit --json
git diff --check
```

`MAP_EXPORT_SPECIALIST_EVIDENCE=1` más la prueba focalizada
`npm exec -- vitest run tests/integration/specialists.test.ts` restaura las
evidencias autorizadas de 03.3 en `_test` y genera exportes deterministas.
`npm exec -- tsx scripts/phase-05/verify-runtime.ts` comprueba contextos propios
sin generar prompts. El probe real se reservó antes de correr y requiere
`MAP_REAL_SPECIALIST_PROBE=1`, modelo seleccionado y
`npm exec -- tsx scripts/phase-05/probe.ts --confirm`. El presupuesto local
impide una repetición accidental.

### AU. Problemas encontrados

El descubrimiento inicial falló con `AgentNotFoundError` y la resolución
inmediatamente posterior con `MODEL_UNAVAILABLE`; ambos con cero prompts.
Se verificó disponibilidad y se agregó una espera acotada sin fallback.
Los logs resumidos no devolvieron el detalle de skill y delegación; se
consultaron los contextos diagnósticos. Se corrigieron resolución de rutas
Turbopack y determinismo del orden en una prueba previa de Fase 04. Al
añadir un tercer recorrido visual, seis inicios de sesión chocaron con el
límite de cinco intentos de Better Auth; se ajustó solo el límite del
harness Chromium protegido por la base `_test`. No fue un `429` de OpenCode.

### AV. Decisiones técnicas

Versiones append-only y pins por proyecto. Exportación administrativa
deny-by-default. Un probe sintético separado emplea un permiso puntual y
fijado en código. Lectura de contexto confirma los efectos observables.

### AW. Criterios de aceptación

| Criterio | Clasificación |
|---|---|
| Gestión, creación, biblioteca, importación controlada y separación de internos | APROBADO |
| Materialización histórica, reutilización, procedencia, versionado y asignaciones | APROBADO |
| Delegación declarativa, ciclos, límites, roles y aislamiento | APROBADO |
| ModelResolver, manifiesto, exportación reproducible y sandbox | APROBADO |
| Sesión personalizada, skill cargada y delegación real sintética | APROBADO |
| Regresión, Typecheck, ESLint, Build, HTTP y Chromium | APROBADO |
| Materialización desde Chromium e histórica en PostgreSQL `_test` | APROBADO |
| Historial navegable sin diff visual dedicado | LIMITACIÓN ACEPTADA |
| Auditoría y omisión de symlink por `EPERM` | LIMITACIÓN ACEPTADA |
| Repositorios reales | BLOQUEADO |
| Fase 06 | NO EJECUTADO |

### AX. Limitaciones pendientes

El descubrimiento de skills no acredita aislamiento individual por agente.
El probe no certifica toda la combinación de formatos, ni impactos de
archivos auxiliares, mecanismos externos o aislamiento Windows. No lee
repositorios reales. Persisten TOCTOU, reparse points no certificados y EPERM.
La materialización histórica se valida en integración; el caso visual usa
una recomendación controlada respaldada por un inventario sintético.
La compatibilidad de agentes existentes se limita a indicadores de archivo
cuando el informe no contiene su configuración.

### AY. Recomendaciones para Fase 06

Revisar evidencia y autorizar el alcance por separado. La composición futura
de cada ejecución debe fijar pins y digest y comprobar permisos efectivos
antes de iniciar sesión. La aprobación administrativa no habilita el disco.

### AZ. Estado final

**Completada funcionalmente sobre fixtures**, pendiente de revisión. La
materialización histórica se verificó en integración y los roles se
verificaron en HTTP y Chromium. La aprobación no habilita repositorios
reales ni implica autorización productiva. Fase 06 no iniciada.
