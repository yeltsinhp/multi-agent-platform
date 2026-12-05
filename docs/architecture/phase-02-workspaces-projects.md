# Arquitectura de Fase 02 — Workspaces y proyectos

## Alcance

Fase 02 implementa gestión multi-Workspace y registro universal declarativo. No
analiza ni accede a las rutas registradas, no ejecuta modelos y no incorpora
dependencias multiproyecto.

## Modelo de datos

```text
User 1──0..1 WorkspacePreference ──0..1 Workspace activo
User 1──* WorkspaceMembership *──1 Workspace
Workspace 1──* Project
```

### Workspace

`id`, nombre, slug normalizado, descripción/categoría libres, estado
`ACTIVE|ARCHIVED`, timestamps y `archivedAt`. El slug se indexa para búsqueda,
pero no es globalmente único: el ID es la identidad y nombres similares entre
tenants no deben generar colisiones ni filtraciones.

### WorkspaceMembership

Una fila única por `(workspaceId,userId)`, rol `OWNER|MEMBER` y estado
`ACTIVE|INACTIVE`. FKs mantienen integridad. Crear Workspace y OWNER ocurre en
una transacción serializable.

### WorkspacePreference

Una fila por usuario persiste `activeWorkspaceId`. Cada lectura valida:

1. usuario autenticado;
2. membresía existente y activa;
3. Workspace activo.

Si falla, la preferencia se limpia. PostgreSQL ofrece coherencia entre pestañas;
no se usa estado global ni `localStorage`. El contexto facilita navegación, pero
cada recurso vuelve a autorizarse.

### Project

Pertenece a un Workspace e incluye nombre/slug, descripción, objetivo, ruta
original/normalizada, etapa declarada, arquitectura libre, etiquetas, estados y
archivado. Son únicos por Workspace:

- `(workspaceId, slug)`;
- `(workspaceId, normalizedPath)`.

Checks SQL impiden estados de análisis/ubicación ficticios y mantienen
consistencia de archivado/clasificación.

## Clasificación abierta

- `AUTO_DETECT`: sin datos declarados; no implica detección ejecutada.
- `DECLARED`: arquitectura o etiquetas aportadas por el usuario.

Arquitectura es texto libre. Las etiquetas admiten hasta 12 valores de 40
caracteres, se normalizan a mayúsculas con `_` y se deduplican. Un futuro
analizador almacenará evidencia detectada/confirmada sin sobrescribir
silenciosamente lo declarado.

## Rutas locales

Se conservan la cadena original y una representación Windows minúscula para
comparaciones. Se aceptan rutas absolutas con unidad y espacios. Se rechazan:

- relativas, `.` y `..`;
- UNC/red, dispositivos y rutas extendidas;
- ADS y `:`;
- controles y caracteres Windows inválidos;
- segmentos vacíos, separadores duplicados;
- nombres `CON`, `AUX`, `NUL`, `COM*`, `LPT*`;
- puntos/espacios finales y raíces de unidad.

La normalización no prueba identidad física. No se invoca `fs`, no se siguen
reparse points y no se comprueba existencia. Linux, macOS, máquinas remotas y
puentes locales podrán añadirse mediante validadores de ubicación separados;
Project no recibe permisos implícitos.

## Servicios

- `workspaces.ts`: crear/listar/consultar/editar/archivar.
- `memberships.ts`: membresía, OWNER y permisos centralizados.
- `workspace-context.ts`: obtener/seleccionar/invalidar contexto.
- `projects.ts`: crear/listar/consultar/editar/archivar con tenant.
- `project-registration.ts`: slug, etiquetas y rutas puras.
- `metrics.ts`: métricas reales del Workspace activo.

Mutaciones sensibles usan transacciones serializables y filtros de estado. Los
schemas Zod son `strict`, por lo que rechazan `userId`, roles, estados y cambios
de Workspace no autorizados.

## Autorización

| Acción | OWNER | MEMBER |
|---|---:|---:|
| Consultar Workspace/proyectos | Sí | Sí |
| Editar/archivar Workspace | Sí | No |
| Crear/editar/archivar proyecto | Sí | No |

No existen endpoints de invitación o administración de membresías. El
aislamiento se implementa en aplicación (servicios obligatorios) y base de datos
(FK, unicidad y checks), pero no con PostgreSQL RLS.

## Rutas web y API

UI:

- `/dashboard`;
- `/dashboard/workspaces[/new|/[workspaceId]|/[workspaceId]/edit]`;
- `/dashboard/projects[/new|/[projectId]|/[projectId]/edit]`;
- `/settings`.

API:

- `GET|POST /api/workspaces`;
- `GET|PATCH /api/workspaces/[workspaceId]`;
- `POST /api/workspaces/[workspaceId]/archive`;
- `GET|PUT|DELETE /api/workspace-context`;
- `GET|POST /api/projects`;
- `GET|PATCH /api/projects/[projectId]`;
- `POST /api/projects/[projectId]/archive`.

No hay `DELETE` físico. El selector cambia contexto en servidor y navega al
dashboard para evitar conservar una vista incompatible.

## Estados

- Workspace/Project: `ACTIVE|ARCHIVED`.
- Membresía: `ACTIVE|INACTIVE`.
- Etapa: `EXISTING|NEW|MIGRATING|UNKNOWN`.
- Ubicación: únicamente `NOT_VERIFIED` en Fase 02.
- Análisis: únicamente `NOT_ANALYZED` en Fase 02.

`VERIFIED`, `ANALYZING`, `ANALYZED`, `FAILED` y `OUTDATED` están reservados para
fases que ejecuten comprobaciones reales.

## Límites

- Sin lectura o autorización de directorios.
- Sin detección de Git/tecnología.
- Sin Analyzer, Ecosystem, dependencias, agentes, skills o ejecución.
- Sin invitaciones, RBAC avanzado o RLS.
- OpenCode permanece en loopback y restringido a `sandbox/`.
