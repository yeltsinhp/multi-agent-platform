# Fase 05 — Universal Agent Manager y Skill Manager

## Definiciones y revisión

El servicio privado de Next.js utiliza Better Auth, Zod y Prisma. Un modelo
común representa definiciones `PRIMARY`, `SUBAGENT`, `BOTH` y `SKILL`.
Cada definición tiene Workspace, alcance opcional de proyecto, identificador
único, creador, procedencia y estado `DRAFT`, `ACTIVE`, `DISABLED` o
`ARCHIVED`. Los agentes internos siguen en sus configuraciones propias
de OpenCode; no son definiciones editables desde este módulo.

Cada edición crea una fila nueva de `SpecialistVersion`. Publicar crea otra
versión con autor, contenido y SHA-256 y exige revisión explícita. Restaurar
crea un borrador nuevo. Un trigger SQL impide actualizar versiones. La UI
muestra contenidos históricos para comparar; no modifica la fila original.

```text
Workspace ── SpecialistDefinition ── SpecialistVersion
Project ── SpecialistAssignment ── versión publicada de agente
               ├─ SpecialistSkillLink ── versión publicada de skill
               └─ SpecialistDelegation ── otra asignación del mismo proyecto
SpecialistDefinition ── SpecialistMaterialization ── procedencia de análisis
Project ── TeamManifest (snapshot reproducible)
SpecialistEvent ── actor, acción, destino, fecha y detalle
```

Las asignaciones fijan versiones. Cambiar una asignación de agente obliga a
revisar sus delegaciones; publicar nuevas versiones no cambia sus pins.
Retirar deshabilita la asociación. Las FKs compuestas restringen tenant,
proyecto y definición/versión; los servicios validan tipo, estado y alcance.
Una skill privada de proyecto no puede asignarse a otro proyecto. Duplicar
mantiene el alcance; no hay promoción implícita.

## Recomendaciones e importación

Los informes de Project Analyzer aportan propuestas, filas de evidencia e
indicadores existentes. Una materialización es idempotente por Workspace,
informe y referencia. Puede crear borrador editable o enlazar una definición
compatible. Conserva la propuesta original, aceptación, origen y evidencia.
Se rechazan materializaciones nuevas de informes obsoletos y recomendaciones
sin evidencia resoluble. Los indicadores de archivo son pistas: no se les
atribuye contenido, tipo real ni permisos no capturados.

La biblioteca acepta Markdown provisto literalmente con frontmatter básico
`name` y `description`, referencia HTTPS y revisión declarada. Rechaza
credenciales en la URL y directivas adicionales. No descarga, consulta ni
instala la referencia. La licencia es declarada. La interfaz muestra el
texto escapado y advertencias heurísticas; la revisión humana es obligatoria
para publicar. Los artefactos no admiten referencias adicionales de archivo.

## Permisos y delegación

Las capacidades solicitadas se enumeran por intención, sin convertirlas en
permisos de herramientas. Las configuraciones administrativas compiladas
deniegan todas las herramientas; una skill no puede ampliarlas. El
compilador rechaza capacidades desconocidas e interpolaciones `{env:…}` y
`{file:…}`. La revisión de texto no sustituye un aislamiento de SO.

Las delegaciones se limitan a asignaciones activas del mismo proyecto, con
destino subagente o `BOTH`, sin autorreferencias, ciclos o cadenas de más de
dos saltos. Las capacidades solicitadas del destino deben ser un subconjunto.
Las aristas son declarativas. Una excepción experimental, limitada al
probe sintético, habilita exactamente un ID de subagente, con profundidad
uno y sin permisos de herramientas en el hijo. No deriva permisos de
contenido administrativo ni instala configuraciones globales.

## Modelos, manifiesto y exportación

Una versión puede heredar el modelo del Worker o solicitar un
`proveedor/modelo`. Se valida explícitamente con el ModelResolver existente
al publicar y generar; no se sustituye un modelo desaparecido ni se modifica
la configuración global. En la exportación heredada se omite `model`;
en una futura sesión será necesario fijar el resultado del resolver.

El snapshot contiene Workspace, proyecto, versiones de agentes y skills,
pins, delegaciones, capacidades, configuración OpenCode y digest.
El registro añade fecha. Repetir la misma entrada devuelve el mismo
manifiesto. Si cambian pins vigentes o delegaciones, la vista etiqueta el
anterior `STALE`. Un digest inválido impide exportar.

La serialización usa `.opencode/opencode.json` con `agents.<id>` (`mode`,
`system`, `description`, `model` opcional y `permissions` ordenados) y
`.opencode/skills/<id>/SKILL.md` con `name`, `description` y metadatos de
autoinvocación. Los IDs están prefijados; el ID de skill incluye el digest.
El descubrimiento de OpenCode es por ubicación. Los pins no implican
aislamiento por agente ni activación automática de una skill. El export
crea un directorio nuevo `sandbox/phase-05-export-*` con rutas reservadas
por la plataforma; nunca usa la ruta registrada del proyecto.

## Interfaz y fases futuras

`/dashboard/agents`, `/dashboard/skills` y sus detalles; el equipo acepta
contexto de proyecto e informe. Ecosystem Analyzer e Impact muestran equipos
existentes y sus skills, sin iniciar tareas. El dashboard cuenta definiciones,
asignaciones, proyectos con equipo y recomendaciones pendientes.

El futuro Blackboard podrá fijar `definitionId`, `versionId`, `projectId`,
`workspaceId`, pins de skills, digest de manifiesto y modelo efectivo para
atribuir cada hallazgo. El futuro Orquestador seleccionará según objetivo y
permisos efectivos; Pixel Office podrá derivar actividad de sesiones y eventos
reales. Ninguno de esos componentes se añadió en Fase 05. Persisten el
bloqueo de repositorios reales, TOCTOU, reparse points y falta de aislamiento
físico. Véase [el informe](../reports/phase-05-report.md).
