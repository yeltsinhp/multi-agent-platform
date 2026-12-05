# Fase 02 — Workspaces y gestión universal de proyectos

### A. Resumen ejecutivo

Se implementó gestión multi-Workspace, membresías OWNER/MEMBER, contexto activo
persistente, CRUD lógico de Workspaces y proyectos universales, clasificación
abierta, validación sintáctica de rutas Windows, métricas reales y aislamiento
multi-tenant. No se accedió a rutas registradas ni se ejecutaron modelos.

Estado final: **COMPLETADA**, con la vulnerabilidad transitiva de Prisma
clasificada como **LIMITACIÓN ACEPTADA para desarrollo local** y bloqueo de
despliegue público sin evaluación formal.

### B. Estado inicial y línea base

- Git contenía Fase 00.1 y Fase 01 sin commit; se preservaron.
- Docker: `map-postgres-dev` y `map-postgres-test`, ambos saludables.
- Línea base fresca: 50/50 unitarias, 3/3 integración, typecheck, lint y build
  aprobados.
- La primera línea base HTTP falló por ejecutar `next build` y `next start` en
  paralelo sobre `.next`; repetida secuencialmente aprobó 4/4. No fue un fallo
  del producto.
- No se repitieron probes con modelos porque el motor no cambió.

### C. Stack y versiones

| Componente | Versión |
|---|---:|
| Node.js | 24.14.0 |
| npm | 11.9.0 |
| Docker / Compose | 29.8.0 / 5.5.1 |
| Next.js / React | 16.4.6 / 19.3.1 |
| TypeScript | 5.9.3 |
| PostgreSQL | 18-alpine |
| Prisma / adapter-pg | 7.10.1 |
| Better Auth | 1.7.29 |
| Zod | 4.6.7 |
| Vitest | 4.1.12 |
| `@opencode/client` | 2.4.3 |

No se añadieron dependencias externas. `@multi-agent-platform/core` se declaró
como dependencia Workspace de la web.

### D. Observación de seguridad de Prisma

- Advisory: GHSA-7589-6fvf-x4pw / CVE-2026-121707.
- Paquete: `effect`.
- Afectadas: `<=3.22.0`.
- Corregida: `3.22.1`.
- Impacto: ReDoS al decodificar entrada no confiable con múltiples spans
  `Schema.String` en `Schema.TemplateLiteral`.
- Cadena instalada:

```text
prisma@7.10.1 (devDependency de packages/database)
└─ @prisma/config@7.10.1
   └─ effect@3.20.0
```

Prisma 7.10.1 es la última versión estable 7.x publicada y fija exactamente
`effect@3.20.0`. Prisma 8 continúa como RC y Better Auth no lo soporta. npm
propone bajar a Prisma 6.12.0, opción explícitamente descartada. No se aplicó
override porque violaría el rango probado por Prisma.

Alcance real: `@prisma/config` se usa en generación/migraciones con esquema y
configuración controlados por el repositorio; no forma parte de los handlers HTTP
ni procesa payloads de usuarios. Mitigación: no exponer el CLI, limitar entradas
de build y mantener despliegue público bloqueado hasta parche compatible.

Fuentes consultadas: advisory oficial de Effect/GitHub, CVE publicado, metadatos
npm y dependencias publicadas de `@prisma/config@7.10.1`.

### E. Arquitectura implementada

```text
Browser ── Better Auth ── Next.js App Router
                           ├─ servicios de autorización
                           ├─ Workspace Context
                           ├─ Project Registration
                           └─ Prisma adapter-pg ── PostgreSQL
OpenCode diagnostic ── loopback; ejecución sigue limitada a sandbox/
```

El dominio puro de rutas/slug/etiquetas vive en `packages/core`. Persistencia y
autorización viven en servicios server-only de `apps/web/lib/server`.

### F. Modelo Workspace

Campos: ID CUID, nombre, slug, descripción, categoría libre, estado, timestamps
y `archivedAt`. La categoría no es enum y admite PERSONAL, COMPANY o cualquier
valor personalizado. No se crearon Workspaces en migración o seed.

El slug se indexa pero no es globalmente único: el ID es identidad y se evita
filtrar colisiones de nombres entre tenants.

### G. Membresías y roles

`WorkspaceMembership` tiene unicidad `(workspaceId,userId)`, FKs, rol
OWNER/MEMBER y estado ACTIVE/INACTIVE.

- OWNER: lectura, edición/archivado de Workspace y gestión de proyectos.
- MEMBER: solo lectura.

La creación de Workspace, OWNER y preferencia inicial usa transacción
serializable. No se implementaron invitaciones o administración de miembros.

### H. Contexto de Workspace activo

`WorkspacePreference` persiste una selección por usuario en PostgreSQL. Funciona
entre recargas y pestañas. Cada lectura revalida membresía y Workspace activos;
si son obsoletos, limpia la preferencia. Cambiar selector navega al dashboard
para descartar detalles incompatibles.

Se probó rechazo de Workspace ajeno e invalidación por membresía inactiva y
Workspace archivado.

### I. Modelo universal de Project

Campos implementados: Workspace, nombre/slug, descripción, ruta original y
normalizada, objetivo, arquitectura declarada, etiquetas, modo de clasificación,
etapa, estados, timestamps y archivado.

Unicidades: `(workspaceId,slug)` y `(workspaceId,normalizedPath)`. El Workspace
no forma parte del schema de actualización y no admite mass assignment.

### J. Clasificación abierta y extensible

- `AUTO_DETECT`: ausencia de información declarada; no representa análisis.
- `DECLARED`: arquitectura libre o una/múltiples etiquetas.
- Máximo 12 etiquetas, 40 caracteres, normalización NFKC, mayúsculas,
  `_` y deduplicación.

No hay enum cerrado de arquitecturas ni requisitos de lenguaje/framework.

### K. Registro de proyectos nuevos y existentes

Se admiten etapas EXISTING, NEW, MIGRATING y UNKNOWN. Un directorio puede ser
vacío o inexistente porque no se inspecciona. Git no se exige ni se detecta.
Migraciones y seed no registran proyectos.

### L. Validación de rutas locales

Se aceptan rutas absolutas con unidad, espacios y separadores `\` o `/`. Se
rechazan rutas relativas, UNC/red, dispositivos/extendidas, ADS, raíces,
segmentos `.`/`..`, controles, caracteres inválidos, separadores ambiguos,
nombres reservados y puntos/espacios finales.

La comparación normaliza unidad, separadores y case. No garantiza identidad
física; no usa `fs`, `realpath`, symlinks, junctions o reparse points.

### M. Migraciones e integridad de datos

Migración: `20261202190000_workspaces_projects`.

Crea seis enums, Workspace, WorkspaceMembership, WorkspacePreference y Project,
con FKs, índices, unicidades y checks SQL para archivado, clasificación y estados
permitidos en Fase 02. Fue aplicada en desarrollo y testing sin reset ni pérdida
de usuarios.

### N. Servicios del dominio

- Workspaces: create/list/get/update/archive.
- Memberships: get/require active/require OWNER/permissions.
- Context: get/set/invalidate.
- Projects: create/list/get/update/archive.
- Paths/classification: validación y normalización puras.
- Metrics: conteos reales del Workspace activo.

Las mutaciones críticas usan transacciones serializables y filtros tenant/estado.

### O. Rutas y endpoints

UI: dashboard, cuatro rutas de Workspaces, cuatro rutas de proyectos, login y
settings. API: colección/detalle/archivo de Workspaces y Projects, contexto,
auth y diagnóstico. Build final: 22 rutas. No existe `DELETE` físico.

### P. Interfaz implementada

- Header con selector persistente.
- Listados, búsqueda, filtros y estados vacíos.
- Formularios universales y categorías personalizadas.
- Tablas, tarjetas, badges, confirmación de archivado y diseño responsive.
- Botón “Analizar proyecto · Fase 03” deshabilitado.
- Tema claro/oscuro y settings/diagnóstico conservados.

### Q. Dashboard y métricas

Métricas reales: Workspaces accesibles, Workspace activo, proyectos activos,
pendientes de análisis, ubicación no verificada y archivados. Con cero datos se
muestran acciones reales de creación, no métricas ficticias.

### R. Seguridad multi-tenant

Cada operación valida sesión, membresía, rol, Workspace activo y pertenencia del
proyecto. Zod `strict` rechaza campos privilegiados. Las consultas de proyectos
siempre incluyen `workspaceId`; respuestas ajenas son 404 para reducir
enumeración. Archivado y autorización se ejecutan transaccionalmente.

Aislamiento: aplicación + restricciones relacionales/checks. PostgreSQL RLS no
se implementó y queda documentado.

### S. Pruebas de regresión

Las 50 unitarias y 3 integraciones previas permanecen dentro de los nuevos
totales. Better Auth, diagnóstico y adaptador sandbox siguen aprobados.

### T. Pruebas de registro universal

Fixtures: monolito, REST API, frontend SSR, móvil, Python, Java, librería,
infraestructura, monorepo/microservicios, arquitectura personalizada, tecnología
desconocida, proyecto nuevo vacío y proyecto sin Git. Ninguno accedió al disco.

### U. Pruebas cross-workspace

Dos usuarios y Workspaces verifican lectura autorizada, MEMBER de solo lectura,
rechazo de escritura, IDOR, contexto ajeno, mass assignment, duplicación de ruta
y archivado. Integración: 10/10. HTTP: 9/9.

### V. Pruebas HTTP y de interfaz

El runner fuerza la base `_test`, crea usuarios/Workspaces efímeros y limpia al
finalizar. Valida páginas renderizadas, métricas, listados, detalle, auth,
registro bloqueado, APIs directas, roles y aislamiento.

No existe dependencia/suite de navegador Playwright; prueba de navegador:
**NO EJECUTADA**. La interfaz fue cubierta a nivel HTTP/render SSR, no mediante
automatización de navegador real.

### W. Typecheck, lint y build

Validación final fresca del 2 de diciembre de 2026:

| Comando | Versión/alcance | Código | Duración | Aprobadas/Fallidas/Omitidas | Estado |
|---|---|---:|---:|---:|---|
| `docker compose config/up/ps` | Compose 5.5.1 | 0 | 0.994 s | 2 saludables / 0 / 0 | APROBADO |
| `npm run db:generate` | Prisma 7.10.1 | 0 | 1.775 s | 1 cliente / 0 / 0 | APROBADO |
| `npm run db:migrate` | 2 migraciones dev | 0 | 1.747 s | 2 aplicadas / 0 / 0 | APROBADO |
| `npm run db:migrate:test` | 2 migraciones test | 0 | 2.076 s | 2 aplicadas / 0 / 0 | APROBADO |
| `npm run db:check:test` | protección `_test` | 0 | 1.159 s | 1 / 0 / 0 | APROBADO |
| `npm run typecheck` | TypeScript 5.9.3 | 0 | 6.968 s | 0 errores / 0 / 0 | APROBADO |
| `npm run lint` | ESLint 9.39.5 | 0 | 3.957 s | 0 errores / 0 / 0 | APROBADO |
| `npm test` | Vitest 4.1.12 | 0 | 1.390 s | 71 / 0 / 0 | APROBADO |
| `npm run test:integration` | Vitest + PostgreSQL test | 0 | 2.018 s | 10 / 0 / 0 | APROBADO |
| `npm run build` | Next.js 16.4.6 | 0 | 6.569 s | 22 rutas / 0 / 0 | APROBADO |
| `npm run test:http` | build + DB test | 0 | 3.961 s | 9 / 0 / 0 | APROBADO |
| `npm audit --json` | npm 11.9.0 | 1 | 2.857 s | 0 / 3 altas / 0 | LIMITACIÓN ACEPTADA |
| `git diff --check` | Git | 0 | 0.059 s | 0 errores / 0 / 0 | APROBADO |
| Pruebas de navegador | no hay suite | — | — | 0 / 0 / 1 | NO EJECUTADO |
| Probes de modelos | componentes sin cambios | — | — | 0 / 0 / 5 | NO EJECUTADO |

`prisma validate` también aprobó el schema. Los probes se omitieron
deliberadamente para no consumir modelos sin cambios en esos componentes.

### X. Auditoría de dependencias

`npm audit`: código 1, 2.857 s, tres entradas altas que representan la misma
cadena Prisma/config/effect; cero críticas, moderadas o bajas. Estado:
**LIMITACIÓN ACEPTADA**, no resultado aprobado.

### Y. Archivos creados y modificados

Principales de Fase 02:

- Prisma schema y migración `20261202190000_workspaces_projects`.
- `packages/core/src/project-registration.ts`.
- `apps/web/lib/server/*`.
- APIs `api/workspaces`, `api/projects`, `api/workspace-context`.
- páginas `dashboard/workspaces` y `dashboard/projects`.
- selector, formularios y archivado.
- pruebas unitarias, integración y HTTP.
- `AGENTS.md`, `README.md`, visión, arquitectura e informe.

Los archivos previos sin commit se conservaron.

### Z. Comandos de reproducción

```powershell
docker compose up -d --wait
npm install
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
npm audit
git diff --check
```

### AA. Problemas encontrados

1. HTTP inicial se lanzó en paralelo con build y agotó el plazo; secuencial
   aprobó. README ahora exige ese orden.
2. La suite HTTP heredada apuntaba a desarrollo; se rediseñó para usar solo test.
3. NodeNext exigió extensiones explícitas en servicios importados por tests; se
   usaron imports `.ts` compatibles con la configuración sin emitir.
4. Prisma mantiene la vulnerabilidad transitiva sin parche estable 7.x.

### AB. Decisiones técnicas

- Preferencia DB para contexto multi-pestaña.
- Categoría y arquitectura abiertas; estados operativos cerrados.
- Slug Workspace no globalmente único.
- Ruta única dentro del Workspace.
- Transacciones serializables en mutaciones sensibles.
- 404 para recursos cross-tenant.
- Sin borrado físico, RLS, inspección de disco o analyzer.

### AC. Criterios de aceptación

Todos los criterios funcionales obligatorios: **APROBADO**. Auditoría Prisma:
**LIMITACIÓN ACEPTADA**. Prueba de navegador: **NO EJECUTADA** porque no existe
suite; HTTP/SSR e integración cubren la interfaz implementada. Fase 03:
**NO INICIADA**.

### AD. Limitaciones y riesgos pendientes

- Sin RLS, invitaciones, recuperación de Workspace o RBAC avanzado.
- Normalización sintáctica no demuestra identidad física.
- Sin autorización de directorios ni análisis.
- Sin detección Git/tecnología.
- CVE de Prisma pendiente.
- Archivado de Workspace conserva sus proyectos para auditoría, pero los vuelve
  inaccesibles mientras el Workspace esté archivado.

### AE. Recomendaciones para la Fase 03

1. Diseñar autorización explícita de directorios y aislamiento de SO.
2. Añadir identidad de máquina/plataforma al modelo de ubicación.
3. Evaluar RLS antes de exposición multiusuario remota.
4. Incorporar Playwright para recorridos críticos.
5. Resolver/reevaluar Prisma CVE antes de despliegue público.
6. Diseñar evidencia detectada separada de clasificación declarada.

### AF. Estado final

**COMPLETADA.**

Se recomienda autorizar Fase 03 solo después de revisión arquitectónica de este
informe y aceptación formal del riesgo Prisma. No se avanzó a Fase 03.
