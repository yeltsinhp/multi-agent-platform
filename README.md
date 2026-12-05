# Multi-Agent Platform — Fase 07 (Orquestación sobre fixtures)

[Fase 07.2: consolidación y validación sobre fixtures](docs/reports/phase-07-2-report.md).

[Fase 08: proveedores, perfiles descriptivos y recuperación](docs/architecture/phase-08-provider-account-management.md).

[Fase 08.1: recuperación individual, impacto de modelos y uso observable](docs/reports/phase-08-1-report.md).

Plataforma local y privada para administrar múltiples Workspaces y registrar
proyectos universales sin imponer lenguaje, framework, arquitectura o Git.
Conserva la POC OpenCode de Fase 00/00.1 y la fundación autenticada de Fase 01.

## Capacidades actuales

- Workspaces personales, empresariales, de equipo, cliente o categoría libre.
- Membresías `OWNER` y `MEMBER`.
- Selector de Workspace persistido en PostgreSQL.
- Registro de proyectos existentes, nuevos, vacíos, con o sin Git y de
  tecnologías desconocidas.
- Arquitectura declarada opcional y hasta 12 etiquetas abiertas.
- Estados `NOT_VERIFIED` y `NOT_ANALYZED` sin fingir análisis.
- Archivado lógico; no existe eliminación física en la interfaz o API.
- Métricas reales del Workspace activo.
- Diagnóstico OpenCode local sin consumo de modelos.

Incluye un Project Analyzer de alcance restringido a fixtures sintéticos y un
Worker independiente. El acceso a repositorios reales está bloqueado.

## Requisitos y preparación

- Windows y PowerShell.
- Node.js 24+, npm 11 y Docker Desktop.
- OpenCode 2.4.3 opcional para diagnóstico.

```powershell
npm install
Copy-Item .env.example .env
# Complete .env con secretos locales aleatorios.
docker compose up -d --wait
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run db:seed
```

Las migraciones preservan usuarios y autenticación. No crean Workspaces ni
proyectos. El seed solo crea la cuenta inicial y es idempotente.

## Uso

```powershell
npm run dev
```

Abra `http://127.0.0.1:3001`.

1. Cree un Workspace en **Workspaces → Crear**.
2. El creador recibe rol `OWNER` de forma atómica.
3. Seleccione el Workspace desde el header.
4. Registre un proyecto mediante una ruta absoluta de Windows.
5. Declare etapa, arquitectura o etiquetas solo si las conoce.
6. Edite o archive desde el detalle.

`MEMBER` puede consultar, pero no editar, crear ni archivar. La interfaz de
invitaciones o administración de miembros todavía no existe.

## Registro de rutas

La Fase 02 realiza exclusivamente:

1. persistencia de la cadena aportada;
2. validación y normalización sintáctica para comparación.

No comprueba existencia, no canonicaliza con el sistema de archivos, no sigue
symlinks/junctions, no detecta Git, no lee archivos y no concede acceso a
OpenCode. Se rechazan rutas relativas, UNC/red, dispositivos, ADS, segmentos
ambiguos, nombres reservados, caracteres inválidos y raíces de unidad.

Una ruta registrada siempre queda:

- ubicación: `NOT_VERIFIED`;
- análisis: `NOT_ANALYZED`.

El proceso de registro permanece separado de la autorización de Fase 03.

## Project Analyzer en Windows

1. Cree un proyecto sintético en un subdirectorio directo de `sandbox/analyzer-fixtures/`
   y registre su ruta absoluta. No copie repositorios reales.
2. Registre la máquina y ejecute el Worker en otra terminal:

   ```powershell
   npm run machine:register
   npm run worker
   ```

3. Desde el detalle del proyecto, solicite acceso como OWNER. En PowerShell:

   ```powershell
   npm run access:authorize -- --project ID_DEL_PROYECTO --verify-only
   npm run access:authorize -- --project ID_DEL_PROYECTO
   ```

4. Inicie **Ejecutar inventario local** y consulte el historial. El inventario no
   consume modelos. Para revocar, use la interfaz o `npm run access:revoke --
   --project ID_DEL_PROYECTO`.

El modo inteligente para fixtures requiere una solicitud de IA, `--allow-ai`
en la aprobación local y `MAP_ANALYZER_FIXTURE_AI=1` en el proceso Worker.
Usa el proveedor configurado en OpenCode. Tras resolver un bloqueo del motor,
`npm run analyzer:resume -- --confirm` habilita nuevas solicitudes sin modificar
el historial ni cambiar la cuenta. El comando vuelve a consultar el catálogo
sin inferencia y exige una máquina registrada, el plazo aplicable vencido y
ninguna sesión propia pendiente de reconciliación.

Si OpenCode solicita autenticación, use `/connect` en su interfaz y seleccione
manualmente una conexión autorizada. Si el proveedor indicó un plazo de
espera, la reanudación local no lo omite. Para las comprobaciones reales de
03.1, únicamente con disponibilidad y autorización explícita:

```powershell
$env:MAP_REAL_ANALYZER_PROBE='1'
try {
  npm run probe:analyzer:consolidation -- --confirm
  # Ejecutar por separado si se autoriza la solicitud adicional:
  npm run probe:analyzer:cancellation -- --confirm
} finally {
  Remove-Item Env:MAP_REAL_ANALYZER_PROBE
}
```

[Consolidación y recuperación](docs/architecture/phase-03-1-security-recovery.md) ·
[Informe 03.1](docs/reports/phase-03-1-report.md).
La [validación 03.2](docs/reports/phase-03-2-report.md) documenta la matriz de
recuperación y los requisitos pendientes antes de consumir modelos.

La [resolución 03.3](docs/architecture/phase-03-3-model-resolution.md) consulta
el catálogo efectivo de OpenCode para el Analyzer. Seleccione un modelo
disponible con `OPENCODE_MODEL` en el entorno del Worker, o déjelo vacío para
validar el predeterminado de OpenCode. Una selección inválida no se sustituye.
Solo el operador local modifica este ajuste; no hay mutaciones web.

```powershell
$env:OPENCODE_MODEL='openai/gpt-6.2-sol'
npm exec -- tsx scripts/phase-03/probe-model.ts # consulta sin generación
```

Los [resultados y comandos del probe acotado](docs/reports/phase-03-3-report.md)
se registran aparte de la regresión sin IA.

## Ecosistemas, dependencias e impacto

En **Ecosistemas**, OWNER puede crear un ecosistema vacío, asociar proyectos
del Workspace, registrar sistemas externos y declarar, confirmar o rechazar
relaciones. MEMBER puede consultar el grafo, las evidencias y el historial.
`A → B` significa «A consume o depende de B»; el impacto de cambiar B se calcula
recorriendo hacia sus consumidores.

La vista React Flow permite seleccionar nodos y relaciones, filtrar por tipo,
resaltar consumidores y navegar por el grafo. Los movimientos visuales duran
solo mientras se mantiene la vista. Los informes conservan su snapshot original;
la vista de historial indica posibles cambios de nodos, relaciones o versiones.

El mismo `npm run worker` procesa proyectos, ecosistemas e impacto con un
límite global de dos plazas en PostgreSQL. El modo determinista funciona sin
OpenCode. Para el modo inteligente de fixtures, cada informe proporcionado debe
tener autorización local vigente para enviar evidencia, el OWNER debe consentir
el trabajo, y el Worker debe ejecutarse con `MAP_ANALYZER_FIXTURE_AI=1`.
Seleccione `OPENCODE_MODEL` explícitamente si no quiere usar el predeterminado
validado del servicio. Los sistemas externos se representan sin consultarlos.

[Arquitectura Fase 04](docs/architecture/phase-04-ecosystem-analyzer.md) ·
[Informe y artefactos Fase 04](docs/reports/phase-04-report.md)

## Agentes, subagentes y biblioteca de skills

En **Agentes** y **Skills**, OWNER crea borradores, revisa, publica y archiva.
Abre **Agentes y equipo del proyecto** para fijar versiones de agentes y
varias skills, declarar delegaciones o generar un manifiesto. El informe
individual permite revisar y materializar recomendaciones o reutilizar una
definición compatible. MEMBER puede consultar. Publicar o asignar versiones
no crea sesiones.

El manifiesto fija versiones, modelos preferidos y capacidades solicitadas.
**Exportar al sandbox** escribe exclusivamente en una nueva carpeta bajo
`sandbox/phase-05-export-*`. Los archivos administrativos deniegan
herramientas. Las referencias externas son metadatos, nunca fuentes de
descarga automática.

[Arquitectura Fase 05](docs/architecture/phase-05-agent-skill-manager.md) ·
[Informe y artefactos Fase 05](docs/reports/phase-05-report.md)

## Tareas y Blackboard

En **Tareas**, OWNER registra el objetivo, criterios, patrón y proyectos de
una colaboración, selecciona asignaciones publicadas y publica en el
Blackboard. MEMBER consulta las publicaciones compartidas. Los mensajes
dirigidos y los reservados no aparecen en su respuesta del servidor.
La cronología conserva secuencias y referencias causales.

El probe de colaboración se ejecuta por CLI únicamente en PostgreSQL `_test`
contra un contrato sintético. No hay disparador productivo en la interfaz.
Vea [arquitectura](docs/architecture/phase-06-blackboard-protocol.md) e
[informe y evidencias](docs/reports/phase-06-report.md).

Fase 06.1 añade revisión por versión, dos rondas de corrección, conflictos
de decisión y turnos persistidos con revocación. El tablero muestra el
historial y permite a OWNER aceptar o rechazar una resolución evaluada.
El encolado de los probes exige consentimiento y PostgreSQL `_test`.
Consulte la [arquitectura de consolidación](docs/architecture/phase-06-1-feedback-conflict-resolution.md)
y el [informe de Fase 06.1](docs/reports/phase-06-1-report.md).

Fase 06.2 incorpora autorización explícita de evidencia por destinatario,
revisión multiproyecto, conjuntos versionados de conflicto y lectura común
de turnos históricos y persistidos. Consulte la
[arquitectura](docs/architecture/phase-06-2-multiproject-blackboard.md) y el
[informe A–AN](docs/reports/phase-06-2-report.md).

En **Tareas → Planificación y ejecución** se pueden proponer planes con
equipos ya fijados en el tablero, revisar su grafo, crear otra versión y
aprobar el digest exacto. El inicio desde web requiere
`MAP_ORCHESTRATION_FIXTURES=1`, PostgreSQL `_test`, una máquina registrada
y consentimiento independiente. El Worker comparte las dos plazas
existentes. La conexión explícita del Worker usa `MAP_COLLABORATION_FIXTURE_AI=1`.
Consulte la [arquitectura](docs/architecture/phase-07-hybrid-orchestrator.md)
y el [informe de alcance y validación](docs/reports/phase-07-report.md).

Fase 06.3 valida la recuperación de un checkpoint legado y cuatro
publicaciones simultáneas de especialistas distintos en PostgreSQL de
pruebas. Consulte el [informe de cierre](docs/reports/phase-06-3-report.md).

## Navegador y probe

```powershell
npx playwright install chromium
npm run build
npm run test:e2e
```

Playwright usa exclusivamente PostgreSQL de pruebas y no consume modelos. El
probe siguiente sí consume modelo; ejecute solo si el proveedor está disponible:

```powershell
$env:MAP_REAL_ANALYZER_PROBE='1'
try {
  npm exec -- vitest run tests/integration/project-analyzer-worker.test.ts -t 'probe real'
} finally {
  Remove-Item Env:MAP_REAL_ANALYZER_PROBE
}
```

Vea [la arquitectura de Fase 03](docs/architecture/phase-03-project-analyzer.md)
y [el informe técnico](docs/reports/phase-03-report.md).

## Clasificación abierta

Sin arquitectura ni etiquetas, el proyecto queda en modo
`AUTO_DETECT`: significa “detectar en un futuro análisis”, no que ya haya sido
analizado. Si el usuario aporta datos, queda `DECLARED`.

Las etiquetas se normalizan, deduplican y admiten valores personalizados. No son
permisos ni una lista cerrada.

## Validación

```powershell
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

`test:http` fuerza `DATABASE_URL=TEST_DATABASE_URL`, crea dos usuarios y datos
efímeros, comprueba aislamiento y los elimina. Debe ejecutarse después de
`npm run build`; no debe correr en paralelo con el build.

Los probes `probe:*` consumen modelos y no se ejecutan para validar Fase 02
porque el motor y los flujos de ejecución no cambiaron.

## Seguridad y límites

- Web `127.0.0.1:3001`; PostgreSQL dev `55432`; test `55433`.
- Registro público bloqueado y cookies de Better Auth protegidas.
- Contexto activo revalidado contra Workspace y membresía activos.
- Unicidad de slug y ruta normalizada de proyecto por Workspace.
- No hay Row-Level Security: el aislamiento combina FKs/índices y servicios de
  autorización del servidor.
- El adaptador continúa limitado a `sandbox/`.
- Prisma 7.10.1 conserva CVE-2026-121707 en una dependencia del CLI/config; vea
  `docs/reports/phase-02-report.md`.

Arquitectura: `docs/architecture/phase-02-workspaces-projects.md`.
