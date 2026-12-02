# Fase 00 — Fundación y validación técnica

### A. Resumen ejecutivo

Se creó desde cero una POC TypeScript/Node.js que integra OpenCode V2 mediante
su cliente HTTP oficial y el servicio local autenticado. Se validaron salud,
sesiones, prompts y respuestas reales, tres directorios ficticios, agentes,
subagentes, una skill, eventos, cancelación y dos ejecuciones concurrentes.
También se implementaron Blackboard, análisis transitivo de dependencias,
estados recuperables y pruebas automatizadas.

El SDK embebido 2.4.3 se evaluó realmente: pudo iniciar y crear una sesión, pero
la generación devolvió `Model unavailable: openai/gpt-5.6-sol`; además introdujo
una incompatibilidad de engine y numerosas alertas transitivas. Se retiró de la
solución. El resultado general es **PARCIAL** porque no existe evidencia de una
API oficial que identifique la cuenta OpenAI activa o sus cuotas para estas
conexiones y el SDK embebido no reutilizó la autenticación existente.

### B. Entorno y versiones

| Herramienta | Versión/estado | Disponibilidad |
|---|---:|---|
| Sistema operativo | Windows NT 10.0.26200.0 | Disponible |
| PowerShell | 5.1.26100.9818 | Disponible |
| Node.js | 24.14.0 | Disponible |
| npm | 11.9.0 | Disponible |
| pnpm | No instalado | No disponible; no se instaló globalmente |
| Corepack | 0.34.6 | Disponible |
| Git | 2.53.0.windows.1 | Disponible |
| OpenCode | 2.4.3 | Disponible |
| Servicio OpenCode | `127.0.0.1:19474`, saludable | Disponible |
| Docker CLI/Engine | 29.8.0 | Disponible |
| Docker Compose | 5.5.1 | Disponible |
| OpenAI | 3 conexiones OAuth almacenadas; modelos listados | Disponible |
| Google | 1 conexión por API key almacenada | Disponible, no utilizada |

`opencode models` mostró modelos OpenAI, incluidos `openai/gpt-5.6-sol`. No se
leyeron valores de credenciales. La API de límites devolvió `data: null`.

### C. Documentación oficial consultada

| Referencia | Capacidad verificada |
|---|---|
| https://opencode.ai/docs/ | Índice V2 |
| https://opencode.ai/docs/build/client/ | Cliente, `Service.ensure`, headers y eventos |
| https://opencode.ai/docs/build/sdk/ | Host embebido y cierre explícito |
| https://opencode.ai/docs/build/sdk/effect/ | Alternativa Effect, no adoptada |
| https://opencode.ai/docs/api/ | Sesiones, prompts, contexto, interrupt y eventos |
| https://opencode.ai/docs/openapi.json | Contrato real de API V2 |
| https://opencode.ai/docs/agents/ | Modos primary/subagent y sesiones hijas |
| https://opencode.ai/docs/permissions/ | Reglas ordenadas y `external_directory` |
| https://opencode.ai/docs/skills/ | Descubrimiento e invocación de skills |
| https://opencode.ai/docs/providers/ | ChatGPT Plus/Pro y OpenAI OAuth |
| https://opencode.ai/docs/cli/providers/ | Listado, activación y cambio manual de cuentas |
| https://opencode.ai/docs/config/ | Configuración V2 y recarga en caliente |
| https://opencode.ai/docs/troubleshooting/ | Salud y ciclo de vida del servicio |

### D. Arquitectura implementada

- `packages/core`: estados, Blackboard y análisis de impacto sin dependencia de IA.
- `packages/opencode-adapter`: contrato `ExecutionEngine` y adaptador para
  `@opencode/client`.
- `scripts/phase-00`: probes explícitos; nunca se ejecutan con `npm test`.
- `sandbox`: proyectos y ecosistema exclusivamente ficticios.
- `.opencode`: tres agentes temporales y una skill.
- `tests`: separación entre unitarias e integración local.

El adaptador descubre/asegura el servicio V2, rechaza hosts no locales, crea una
sesión con ubicación explícita, envía el prompt, espera su finalización, lee el
último texto del asistente y ofrece interrupción. No detiene el servicio
compartido porque no lo creó ni le pertenece.

### E. Estructura de carpetas

```text
multi-agent-platform/
├── .opencode/
│   ├── agents/{phase-00-orchestrator,phase-00-analyst,phase-00-verifier}.md
│   └── skills/phase-00-identification/SKILL.md
├── docs/
│   ├── architecture/product-vision.md
│   └── reports/phase-00-report.md
├── packages/
│   ├── core/src/{blackboard,execution,impact,index}.ts
│   └── opencode-adapter/src/{index,opencode-adapter,types}.ts
├── sandbox/
│   ├── monolith-demo/
│   ├── rest-api-demo/
│   ├── frontend-demo/
│   └── ecosystem-demo/{frontend,mg,ra,dependencies.json}
├── scripts/phase-00/
│   ├── inspect-delegation.ts
│   ├── probe-blackboard.ts
│   ├── probe-cancel.ts
│   ├── probe-opencode.ts
│   └── probe-parallel.ts
├── tests/
│   ├── unit/{blackboard,execution,impact}.test.ts
│   └── integration/recovery.test.ts
├── .env.example
├── .gitignore
├── AGENTS.md
├── README.md
├── opencode.jsonc
├── package.json
├── package-lock.json
├── pnpm-workspace.yaml
└── tsconfig.json
```

Los resultados efímeros se escriben en `artifacts/` y `blackboard/runs/`, ambos
excluidos de Git para evitar persistir transcripciones o evidencia sensible.

### F. Dependencias instaladas

| Dependencia directa | Versión | Justificación |
|---|---:|---|
| `@opencode/client` | 2.4.3 | Cliente oficial, alineado con OpenCode instalado |
| TypeScript | 5.9.3 | Tipado estricto |
| `@types/node` | 24.10.1 | Tipos para Node 24 |
| `tsx` | 4.21.0 | Ejecución reproducible de probes TypeScript |
| Vitest | 4.1.12 | Pruebas unitarias e integración; se actualizó por seguridad |

`@opencode/sdk` 2.4.3 se instaló solo durante la evaluación y luego se retiró.
La auditoría final de producción reporta 0 vulnerabilidades. Queda una alerta
baja de desarrollo en `esbuild@0.27.7`; no se expone servidor de desarrollo.

### G. Integración con OpenCode

- Servicio descubierto: `http://127.0.0.1:19474`.
- Salud: versión 2.4.3, proceso listo.
- Cliente: `Service.ensure()` + `Service.headers()`; no se leen tokens.
- Sesiones: creación y obtención de IDs aprobadas.
- Prompts: respuestas reales recibidas mediante `session.prompt`,
  `experimental.session.wait` y `session.context`.
- Eventos: `session.execution.started` e `session.execution.interrupted`
  observados en stream.
- Cancelación: `interrupt` devolvió `interrupted: true`.
- Finalización: timers liberados; el servicio compartido no fue detenido.
- SDK embebido: host y sesión creados, pero generación bloqueada por modelo no
  disponible; reportó versión `unknown`.

### H. Autenticación y gestión de cuentas

El cliente conectado al servicio compartido utilizó correctamente la
autenticación OpenAI existente: todas las respuestas reales tuvieron
`providerID: openai` y `model: gpt-5.6-sol`, con coste informado por OpenCode de
cero para la conexión ChatGPT.

La interfaz `opencode auth list` enumera etiquetas, método OAuth e IDs internos,
pero no marca la cuenta activa. `auth switch` y `/connect` permiten selección
manual; no se ejecutaron. La documentación describe una cuenta activa por
integración del servicio, no una credencial fijada por sesión. No se encontró
garantía oficial de conservar una sesión ligada a una credencial al cambiarla;
por tanto no se afirma. La API experimental de límites devolvió `null`.
Autenticación y rate limit se clasifican mediante mocks unitarios, sin provocar
fallos reales ni agotamiento.

### I. Agentes y subagentes

Agentes temporales:

- `phase-00-orchestrator`: primary, máximo 6 pasos; solo puede delegar en los
  dos roles permitidos; shell y edición denegados.
- `phase-00-analyst`: subagent, máximo 3 pasos, lectura/grep/glob y skill permitidos.
- `phase-00-verifier`: subagent, máximo 3 pasos, solo lectura/grep/glob.

Evidencia real:

- Padre: `ses_dcbbf9441fferLBLO7DgzVsuQn`.
- Analista: `ses_dcbbf8683ffeOjHaDycys5iTob`; invocó `skill` y `read`.
- Verificador: `ses_dcbbf5c69ffetVhNUZkPrA3QpM`; invocó `read`.
- Resultado final del padre: **APROBADO**.

Las sesiones hijas tuvieron contexto independiente y regresaron al padre como
mensajes sintéticos de subagente. Se observó que el padre puede quedar inactivo
y producir una respuesta intermedia antes de recibir el resultado final.

### J. Pruebas de aislamiento multiproyecto

| Proyecto | Sesión | Resultado |
|---|---|---|
| monolith-demo | `ses_dcbbff2abffe5iS3nV0Z4oOoUY` | `MONOLITH-DEMO` |
| rest-api-demo | `ses_dcbbfd18bffeRw3JXeQIUBnJjs` | `REST-API-DEMO` |
| frontend-demo | `ses_dcbbfb196ffeQIeWucEKAo7XyO` | `FRONTEND-DEMO` |

Cada sesión recibió un `location.directory` absoluto distinto y leyó solo su
identificador. No se observó mezcla de contexto. Sin embargo, Location no es
un sandbox: la política predeterminada de V2 permite directorios externos. Esta
POC añade `external_directory: deny`, shell denegado en agentes y edición
denegada. Un proceso shell autorizado conservaría autoridad del usuario del SO;
fases posteriores requieren proceso aislado, allowlists y potencialmente
contenedores/usuarios separados.

### K. Pruebas de ejecución paralela

| Ejecución | Sesión | Inicio UTC | Fin UTC | Estado |
|---|---|---|---|---|
| parallel-1 | `ses_dcbbeda44ffeThzjCzmoaE2MR0` | 00:56:54.466 | 00:57:00.367 | COMPLETED |
| parallel-2 | `ses_dcbbeda43ffeFhGeSZ1vYc8gdw` | 00:56:54.468 | 00:56:58.889 | COMPLETED |

El muestreo `/api/session/active` mostró simultáneamente ambos IDs desde
00:56:54.535 hasta 00:56:58.871 UTC. Esto demuestra ejecuciones activas
concurrentes dentro del servidor, no solo solicitudes lanzadas con
`Promise.all`. El archivo completo está en `artifacts/parallel-evidence.json`.
La concurrencia máxima fue 2 y el timeout 120 segundos.

### L. Blackboard

`blackboard/runs/phase-00/board.json` contiene objetivo, dos criterios,
hallazgos, referencias a resultados, verificación, ronda y eventos.
`agents/analyst.md` y `agents/verifier.md` separan escrituras y evitan carreras.
Resultado: **APPROVED** en una ronda. La inspección fue
`frontend, mg, ra, starlink-api`; modificación propuesta: solo `frontend`.

### M. Dependencias entre proyectos

`sandbox/ecosystem-demo/dependencies.json` modela:

```text
frontend → mg → ra → starlink-api (externa)
```

`analyzeImpact` recorre dependencias directas y transitivas, detecta proyecto
desconocido y mantiene `inspect` separado de `modify`. La prueba unitaria
confirma que una API externa puede inspeccionarse sin marcarse para modificación.

### N. Recuperación y manejo de errores

- Estados: PENDING, RUNNING, COMPLETED, FAILED, CANCELLED y BLOCKED.
- Transiciones inválidas producen error.
- Tareas PENDING pueden recuperarse.
- Blackboard se guarda y recupera desde JSON.
- Timeout: `AbortController` con 120 segundos en probes reales.
- Cancelación real: sesión `ses_dcbbe651effeF33yli0be52U4t`, activa antes,
  inactiva después; eventos started/interrupted.
- Errores 401, 429 y timeout: clasificación simulada, claramente separada.
- SDK real: error `ServiceUnavailableError` por modelo no disponible.

No se probó un error real de autenticación ni cuota para no alterar cuentas o
consumir límites.

### O. Pruebas automatizadas

| Comando | Resultado |
|---|---|
| `npm run typecheck` | APROBADO, 0 errores |
| `npm test` | 5 aprobadas, 0 fallidas |
| `npm run test:integration` | 1 aprobada, 0 fallidas |
| `npm run probe:blackboard` | APROBADO |
| `npm run probe:opencode` | 3 proyectos + delegación real aprobados |
| `npm run probe:parallel` | 2/2 completadas, concurrencia demostrada |
| `npm run probe:cancel` | Interrupción y eventos aprobados |
| SDK embebido (evaluación retirada) | FALLIDO: modelo no disponible |

No hubo pruebas omitidas en suites automatizadas. Los probes reales no forman
parte de `npm test`.

### P. Seguridad

- Solo localhost; se rechaza un endpoint no local.
- Autenticación delegada a OpenCode; no se leen bases de datos ni archivos de auth.
- `.env`, logs, artefactos y ejecuciones Blackboard ignorados por Git.
- Agentes sin shell/edición y con límites de pasos.
- Acceso externo denegado en configuración de proyecto.
- Sin commits, push, merge, despliegues o cambios globales.
- Auditoría de producción: 0 vulnerabilidades.
- Riesgo pendiente: alerta baja de `esbuild` en desarrollo.
- Riesgo estructural: permisos de OpenCode son controles del motor, no
  aislamiento equivalente al SO.

### Q. Archivos creados y modificados

- Raíz: `package.json`, `package-lock.json`, `tsconfig.json`,
  `pnpm-workspace.yaml`, `.gitignore`, `.env.example`, `opencode.jsonc`,
  `AGENTS.md`, `README.md`.
- Arquitectura/informe: `docs/architecture/product-vision.md`,
  `docs/reports/phase-00-report.md`.
- Dominio: `packages/core/src/*.ts` y manifiesto.
- Integración: `packages/opencode-adapter/src/*.ts` y manifiesto.
- Probes: cinco archivos en `scripts/phase-00/`.
- Pruebas: tres unitarias y una integración.
- Sandbox: identificadores/README de tres demos y tres nodos del ecosistema,
  más `dependencies.json`.
- OpenCode: tres agentes Markdown y una skill.
- Evidencia runtime ignorada: `artifacts/parallel-evidence.json` y
  `blackboard/runs/phase-00/**`.

### R. Comandos para reproducir la implementación

```powershell
Set-Location "C:\Users\Yeltsin\Documents\project\multi-agent-platform"
npm install --ignore-scripts
opencode service status
opencode api get /api/info
opencode auth list
opencode models
npm run typecheck
npm test
npm run test:integration
npm run probe:blackboard
npm run probe:opencode
npm run probe:parallel
npm run probe:cancel
npm audit --omit=dev
git status --short
```

No ejecutar probes reales de forma automática en CI ni sin una cuenta conectada.

### S. Problemas encontrados

1. `pnpm` ausente: se usó npm Workspaces; no se instaló globalmente.
2. La primera política de shell/edición bloqueó también la sesión implementadora
   por recarga en caliente. Se corrigió dejando esas denegaciones en agentes.
3. La primera llamada SDK usó el campo incorrecto `modelID`; el contrato V2 real
   exige `ModelRef.id`. Corregido durante evaluación.
4. SDK embebido: versión `unknown`, aviso SQLite experimental y modelo no
   disponible pese a existir en el servicio compartido. Se retiró.
5. SDK arrastraba 31 vulnerabilidades de producción y engine incompatible; su
   retirada redujo producción a cero.
6. Vitest 4.0.15 tenía advisories; actualizado a 4.1.12.
7. `esbuild@0.27.7` conserva una alerta baja de desarrollo sin resolución
   automática compatible.
8. La respuesta inicial del orquestador precedió a los subagentes; fue necesario
   inspeccionar contexto/eventos posteriores para obtener el veredicto final.

### T. Criterios de aceptación

| Criterio | Estado | Evidencia |
|---|---|---|
| Entorno y versiones | APROBADO | Tabla B |
| Estructura mínima | APROBADO | Árbol E |
| Compatibilidad SDK | FALLIDO | Modelo no disponible; SDK retirado |
| Comunicación local OpenCode | APROBADO | Health 2.4.3 |
| Crear sesión | APROBADO | IDs reales |
| Prompt/respuesta real | APROBADO | Tres identificadores |
| Autenticación OpenAI existente | APROBADO | Cliente/servicio compartido |
| Sesiones en directorios distintos | APROBADO | Tabla J |
| Garantías/limitaciones aislamiento | APROBADO | Sección J/P |
| Agentes y subagentes | APROBADO | Padre + dos hijos |
| Paralelismo con evidencia | APROBADO | Active samples |
| Blackboard funcional | APROBADO | APPROVED, una ronda |
| Dependencias multiproyecto | APROBADO | Grafo y prueba |
| Recuperación mínima | APROBADO | Persistencia + estados |
| Unitarias y typecheck | APROBADO | 6 pruebas, 0 fallos |
| Sin exposición de secretos | APROBADO | No se leyeron valores |
| Informe técnico | APROBADO | Este documento |
| Cuenta activa y cuotas oficiales | BLOQUEADO | Lista sin activa; límites `null` |

### U. Decisiones técnicas

1. Adoptar cliente HTTP oficial, no SDK embebido, para reutilizar auth existente.
2. Usar npm en Fase 00 porque pnpm no está instalado; conservar archivo workspace.
3. Mantener interfaz `ExecutionEngine` para sustituir OpenCode.
4. Usar archivos JSON/Markdown para Blackboard POC, no base de datos.
5. Separar resultados por agente para evitar escrituras concurrentes.
6. Conservar probes reales fuera de pruebas predeterminadas.
7. Distinguir inspección de modificación en análisis de impacto.
8. No detener el servicio compartido ni asumir propiedad de su proceso.

### V. Recomendaciones para la Fase 01

- Basar la integración inicial en `@opencode/client` y servicio local.
- Fijar matriz soportada de Node/OpenCode y probar upgrades en aislamiento.
- Diseñar un supervisor de eventos que soporte respuestas intermedias de padres.
- Implementar políticas por empresa/proyecto fuera del prompt y aislamiento de proceso.
- Persistir ejecuciones/eventos con idempotencia antes de añadir UI.
- Resolver/aceptar explícitamente la alerta dev de esbuild.
- No diseñar gestión automática de cuentas hasta que exista contrato oficial;
  mantener `/connect`/`auth switch` manual.
- Añadir pruebas de contrato contra cada versión de OpenCode soportada.

### W. Estado final

**PARCIAL.**

La integración principal mediante cliente/servidor local quedó validada, pero el
SDK embebido no reutilizó de forma funcional el modelo/autenticación existente y
las interfaces oficiales no permitieron identificar la cuenta activa ni cuotas.
Recomiendo avanzar a la Fase 01 **solo después de que el usuario acepte
formalmente usar `@opencode/client` como integración inicial y mantenga la
gestión de cuentas manual en OpenCode**.
