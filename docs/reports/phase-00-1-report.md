# Fase 00.1 — Consolidación y cierre técnico

### A. Resumen ejecutivo

Se consolidó la Fase 00 manteniendo `@opencode/client` y el servicio local
compartido como motor inicial. Se añadieron 32 casos unitarios directos del
adaptador (40 pruebas unitarias totales), persistencia atómica de ejecuciones,
recuperación real desde checkpoint, cancelación con evidencia, Blackboard real
entre dos sesiones independientes y materialización de evidencia de delegación.

Vitest 4.1.12 está declarado, bloqueado e instalado. El registro 4.0.15 se
originó en una caché antigua: `ResultsCache.readFromCache()` conserva el campo
de versión leído y lo vuelve a escribir aunque el binario sea nuevo. Se limpió
con `vitest --clearCache`; la caché regenerada y las ejecuciones frescas indican
4.1.12. Estado final: **COMPLETADO**.

### B. Estado inicial

- La POC existente ya conectaba con OpenCode, separaba dominio/adaptador y tenía
  evidencia válida de concurrencia.
- El adaptador validaba el hostname, pero no protocolo, credenciales embebidas,
  respuestas malformadas ni directorios autorizados.
- No había pruebas directas del adaptador.
- Blackboard era determinista y la recuperación solo recargaba JSON local.
- Cancelación y delegación estaban descritas, pero faltaban artefactos dedicados.
- `node_modules/.vite/.../results.json` conservaba `version: 4.0.15`; la
  instalación activa y el lock correspondían a 4.1.12.
- Git estaba limpio al iniciar; no se realizaron commits.

### C. Entorno y versiones

| Componente | Declarado | Instalado/estado |
|---|---:|---:|
| Node.js | `>=24` | 24.14.0 |
| npm | 11.9.0 | 11.9.0 |
| OpenCode | documentación previa 2.4.3 | 2.4.3 |
| Servicio OpenCode | localhost | `http://127.0.0.1:19474` |
| `@opencode/client` | 2.4.3 | 2.4.3 |
| Vitest | 4.1.12 | 4.1.12 |
| TypeScript | 5.9.3 | 5.9.3 |
| `package-lock.json` | lockfile v3 | coherente con `npm ls` |

Las dependencias opcionales ausentes reportadas por npm corresponden a
plataformas o integraciones no utilizadas. `npm audit --omit=dev` informó cero
vulnerabilidades.

### D. Decisiones arquitectónicas

1. Mantener npm Workspaces, TypeScript estricto y Node.js 24.
2. Mantener `@opencode/client`; el SDK embebido no bloquea el MVP.
3. Conectar solo por HTTP sobre loopback.
4. Canonicalizar directorios y restringir sesiones reales a `sandbox/`.
5. Persistir respuestas del Blackboard desde el orquestador porque los agentes
   permanecen en modo de solo lectura.
6. Recuperar tareas mediante una sesión nueva y checkpoint, sin afirmar
   reanudación exacta de una generación.
7. Bloquear una ejecución y pausar asignaciones ante errores 401/429.
8. Mantener `/connect` como selección manual de cuenta.

### E. Pruebas del adaptador

`tests/unit/opencode-adapter.test.ts` comprueba mediante cliente simulado:

- loopback IPv4, `localhost` e IPv6;
- rechazo de host externo, URL inválida, HTTPS, `file:`, credenciales y hostname
  engañoso;
- transporte sin redirecciones automáticas, rechazo de 3xx y validación del
  destino antes de usar la red;
- directorios canónicos dentro/fuera de la raíz permitida;
- creación correcta, respuesta sin ID, incompleta, inesperada y error del cliente;
- prompt correcto, vacío, sin asistente, contexto/contenido inesperado;
- propagación de 401, 429, conexión y timeout/abort;
- transmisión de `AbortSignal`;
- cancelación correcta, sesión inexistente, error y respuesta incompleta;
- contratos TypeScript de sesión, prompt y cancelación.

Son mocks sin red ni consumo. La API pública del cliente se usa solo en el punto
de composición y permite inyectar el transporte restringido.

### F. Blackboard independiente

Ejecución aprobada: `blackboard-2026-12-02T12-28-02-452Z`.

- Analista: `ses_dc94619b8ffe9fyIgHU1BNsOrr`.
- Verificador: `ses_dc94619b1ffezOq42CeeksOhNJ`.
- Directorio: `sandbox/monolith-demo/.phase-00-runs/<run-id>/`.
- Primera ronda: fixture incompleta, **REJECTED**.
- Segunda ronda: hallazgo corregido con `PROJECT_ID.txt`, **APPROVED**.
- Estado final: `COMPLETED`, dos rondas.

El orquestador escribió `findings.md` y `verification.md`; las dos sesiones
generaron las respuestas y el verificador leyó los archivos persistidos.

Hubo un primer intento fallido (`blackboard-2026-12-02T12-27-20-231Z`): la
instrucción persistente del analista exigía responder solo el identificador e
impidió aplicar la corrección. Se ajustó esa instrucción y la repetición aprobó.

### G. Recuperación

Ejecución final: `recovery-2026-12-02T12-34-59-162Z`.

- Sesión original: `ses_dc93fbdf7ffeCVaSdrhA0C7JeX`.
- Estado activo antes de interrupción: sí.
- Interrupción: `interrupted: true`; estado posterior inactivo.
- Estado persistido: `CANCELLED`, con objetivo y checkpoint.
- Se descartaron las referencias del coordinador, no el servicio compartido.
- Sesión nueva: `ses_dc93fbd08ffec2XPIOfw6fa1gT`.
- Resultado reconstruido: `REST-API-DEMO`.
- Estado final: `COMPLETED`, sin trabajo pendiente.

La modalidad fue **recuperación de tarea mediante nueva sesión**.

### H. Cancelación

Ejecución: `cancellation-2026-12-02T12-28-30-188Z`.

- Sesión propia: `ses_dc945ad9affeLYkcvRQ03AS3CU`.
- Activa antes: sí.
- Respuesta: `interrupted: true`.
- Activa después: no.
- Eventos: `session.execution.started` y
  `session.execution.interrupted`.
- Estado final: `CANCELLED`; consumidor de eventos liberado.

### I. Agentes, subagentes y skills

Se reutilizó la ejecución previa sin consumir otro prompt. El contexto oficial
confirmó:

- Padre `ses_dcbbf9441fferLBLO7DgzVsuQn`, rol `phase-00-orchestrator`.
- Herramienta `subagent` observada.
- Analista hijo `ses_dcbbf8683ffeOjHaDycys5iTob`, completado; herramientas
  `skill` y `read`.
- Verificador hijo `ses_dcbbf5c69ffetVhNUZkPrA3QpM`, completado; herramienta
  `read`.
- Veredicto del padre: `APROBADO`.

### J. Concurrencia

Se conserva `artifacts/parallel-evidence.json` porque el componente de
concurrencia no cambió. Las sesiones distintas
`ses_dcbbeda44ffeThzjCzmoaE2MR0` y `ses_dcbbeda43ffeFhGeSZ1vYc8gdw`, en
directorios independientes, estuvieron simultáneamente presentes en
`session.active` entre 00:56:54.535 y 00:56:58.871 UTC. Ambas terminaron
`COMPLETED`. El límite continúa siendo dos.

### K. Seguridad

- Endpoint base: solo `http:` y hosts exactos `127.0.0.1`, `localhost`, `[::1]`.
- Se rechazan URL inválida, protocolos distintos y credenciales embebidas.
- El transporte usa `redirect: "manual"` y rechaza toda respuesta 3xx.
- `realpath` evita traversal/symlinks fuera de las raíces autorizadas.
- Agentes sin shell ni edición; acceso externo denegado por OpenCode.
- Timeouts de 120 segundos, dos ejecuciones concurrentes y dos rondas máximas.
- `.env`, artefactos y runs se excluyen de Git.
- No se leyeron ni almacenaron credenciales.

Estos son controles de aplicación y herramientas. OpenCode y los procesos aún
heredan permisos del usuario de Windows; no existe aislamiento de SO completo.

### L. Gestión de cuentas

La autenticación pertenece al servicio local de OpenCode. La plataforma no
almacena credenciales, no identifica la cuenta/plan, no consulta cuotas y no
cambia cuentas. `/connect` queda como mecanismo manual. Un error de autenticación
o límite clasifica la ejecución como `BLOCKED`, indica pausa de nuevas
asignaciones y permite recuperar luego desde el estado persistido.

### M. Archivos creados y modificados

**Creados**

- `tests/unit/opencode-adapter.test.ts`: contrato y seguridad del adaptador.
- `scripts/phase-00/probe-blackboard-independent.ts`: Blackboard real.
- `scripts/phase-00/probe-recovery.ts`: recuperación real.
- `docs/reports/phase-00-1-report.md`: este informe.

**Modificados**

- `packages/opencode-adapter/src/{types,opencode-adapter}.ts`.
- `packages/core/src/execution.ts`.
- `tests/unit/execution.test.ts`.
- `tests/integration/recovery.test.ts`.
- `scripts/phase-00/{probe-cancel,inspect-delegation}.ts`.
- `.opencode/agents/phase-00-analyst.md`.
- `package.json`, `.gitignore`, `README.md`, `AGENTS.md`.
- `docs/architecture/product-vision.md`.

### N. Pruebas ejecutadas

| Comando | Tipo | Fecha local | Duración | Resultado | Código | Aprobadas/Fallidas |
|---|---|---|---:|---|---:|---:|
| `npm run typecheck` | estática | 2026-12-02 | 2.116 s | APROBADO | 0 | 0 errores |
| `npm test` | unitarias/mocks | 2026-12-02 | 1.099 s | APROBADO | 0 | 40/0 |
| `npm run test:integration` | integración local | 2026-12-02 | 1.051 s | APROBADO | 0 | 2/0 |
| `npm run probe:blackboard:independent` (1) | modelo real | 2026-12-02 | 24.3 s | FALLIDO | 1 | rechazo final |
| `npm run probe:blackboard:independent` (2) | modelo real | 2026-12-02 | 24.5 s | APROBADO | 0 | 2 rondas |
| `npm run probe:cancel` | modelo real/eventos | 2026-12-02 | <1 s | APROBADO | 0 | 1/0 |
| `npm run probe:recovery` (validación transporte) | modelo real | 2026-12-02 | 8.9 s | FALLIDO | 1 | carrera al confirmar inactividad |
| `npm run probe:recovery` (final) | modelo real | 2026-12-02 | 5.350 s | APROBADO | 0 | 1/0 |
| `npm run probe:delegation:evidence` | inspección API | 2026-12-02 | <1 s | APROBADO | 0 | 2 hijos |
| `npm audit --omit=dev` | seguridad | 2026-12-02 | <1 s | APROBADO | 0 | 0 vulnerabilidades |

No hubo pruebas omitidas. Vitest fue ejecutado de forma fresca con 4.1.12.

### O. Artefactos de evidencia

| Ruta | Evidencia |
|---|---|
| `artifacts/blackboard-independent-evidence.json` | dos sesiones, rondas y eventos |
| `artifacts/recovery-evidence.json` | checkpoint, interrupción y sesión nueva |
| `artifacts/cancellation-evidence.json` | actividad, interrupt y eventos |
| `artifacts/delegation-evidence.json` | padre, hijos, roles, tools y skill |
| `artifacts/parallel-evidence.json` | actividad concurrente muestreada |

Son artefactos runtime ignorados por Git para evitar persistir transcripciones.

### P. Problemas encontrados

1. Caché Vitest 4.0.15: era residual y Vitest propagaba su campo de versión al
   reescribir resultados. `vitest --clearCache` la regeneró como 4.1.12; `npm ls`,
   lock y ejecuciones frescas también usan 4.1.12.
2. Primer Blackboard independiente falló por contradicción en la instrucción del
   analista. Se permitió incluir evidencia cuando los criterios lo requieren.
3. La escritura directa de agentes está denegada intencionalmente; el orquestador
   persiste sus respuestas.
4. El transporte oficial acepta un `fetch` inyectado; se utilizó para impedir
   redirecciones y validar que cada solicitud permanezca en loopback.
5. Una repetición de recuperación confirmó `interrupt`, pero consultó actividad
   antes de que el servidor retirara la sesión y salió con código 1. Se sustituyó
   la espera fija por sondeo acotado; la ejecución final aprobó.

### Q. Criterios de aceptación

| Criterio | Estado |
|---|---|
| Discrepancia Vitest resuelta | APROBADO |
| Typecheck fresco | APROBADO |
| Unitarias frescas | APROBADO |
| Integración fresca | APROBADO |
| Pruebas directas del adaptador | APROBADO |
| Blackboard entre sesiones independientes | APROBADO |
| Recuperación de tarea real interrumpida | APROBADO |
| Cancelación verificable | APROBADO |
| Agentes/subagentes/skill | APROBADO |
| Concurrencia conservada | APROBADO |
| Aislamiento documentado | APROBADO |
| Sin credenciales almacenadas | APROBADO |
| Cuentas y cuotas formalizadas | APROBADO |
| Documentación actualizada | APROBADO |
| Informe de cierre | APROBADO |
| SDK embebido | LIMITACIÓN ACEPTADA |
| Cuenta activa/cuotas programáticas | LIMITACIÓN ACEPTADA |
| Reanudación exacta de generación | LIMITACIÓN ACEPTADA |

### R. Comandos de reproducción

```powershell
Set-Location "C:\Users\Yeltsin\Documents\Project\multi-agent-platform"
npm ls @opencode/client vitest --depth=0
opencode service status
npx vitest --clearCache
npm run typecheck
npm test
npm run test:integration
npm run probe:blackboard
npm run probe:blackboard:independent
npm run probe:cancel
npm run probe:recovery
npm run probe:delegation:evidence
npm run probe:parallel
npm audit --omit=dev
git status --short
```

Los probes reales consumen modelo y deben ejecutarse explícitamente.

### S. Riesgos pendientes

- Los permisos del motor no sustituyen aislamiento de procesos o usuarios.
- Los artefactos pueden contener prompts/respuestas ficticias; deben mantener
  retención y acceso controlados.
- La coordinación en archivos no ofrece transacciones distribuidas.
- No hay garantía de identidad de cuenta entre ejecuciones.

### T. Estado final

**COMPLETADO.**

Recomiendo cerrar formalmente la Fase 00. Técnicamente puede avanzarse a la
Fase 01, pero solo después de autorización expresa del usuario.
