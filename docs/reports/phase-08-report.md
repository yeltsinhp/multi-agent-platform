# Fase 08 — Account Manager, Provider Management y recuperación

| Sección | Evidencia y alcance |
|---|---|
| A. Resumen ejecutivo | Gestor local con catálogo sin inferencia, perfiles descriptivos, pausa compartida y recuperación de cola. No se abre Fase 09. |
| B. Estado inicial | Fase 07.2 aprobada sobre fixtures; pausa existente en `LocalMachine`, recuperación de análisis y ModelResolver. |
| C. Regresión inicial | Los 55 artefactos, Docker, 15 migraciones, 129 unitarias y 98 integraciones pasaron. El build inicial alcanzó cambios nuevos y detectó `defaultValue` en `TextInput`; no se contabiliza como build limpio de línea base. |
| D. Stack y versiones | Node 24.14.0, npm 11.9.0, OpenCode y SDK 2.4.3, Next 16.4.6, React 19.3.1, Prisma 7.10.1, Better Auth 1.7.29, Zod 4.6.7, Vitest 4.1.12, Playwright 1.65.2. |
| E. Arquitectura | Misma cola, Worker y adaptador. CLI local para mutaciones de motor; web multi-tenant para perfiles y lectura. |
| F. Capacidades reales | `engine-capabilities.json` cruza documentación oficial, tipos instalados, diagnóstico y evidencia histórica. |
| G. Provider Manager | Lee observaciones fechadas, máquinas relevantes, estado de pausa, trabajos visibles y contadores. |
| H. Account Manager | OWNER crea, edita, selecciona y archiva perfiles del Workspace. |
| I. Perfiles descriptivos | El caso simulado cambia la etiqueta ChatGPT Plus a ChatGPT Pro y conserva autenticación `UNKNOWN`. |
| J. Autenticación observable | Un catálogo accesible no prueba una inferencia autorizada. El diagnóstico conservado muestra `UNKNOWN`. |
| K. Identidad y suscripción | No expuestas por el catálogo del motor. `credential.list` puede contener secretos; no se usa. |
| L. Proveedores | Enumerados con `provider.list`; la activación de configuración no equivale a cuenta activa o inferencia. |
| M. Modelos | `model.list` y `model.default` por ubicación; se proyectan IDs y vigencia, no el cuerpo de configuración. |
| N. ModelResolver | Comparte la selección para diagnóstico y ejecución. Se conserva la política de proveedores permitidos. |
| O. Configuración | Modelo previamente fijado en la unidad/participante, versión explícita, entorno Worker y predeterminado. Perfiles informativos. |
| P. Diagnóstico | CLI manual sin inferencia y observación fechada. El endpoint legado aplica caché local de 15 s. |
| Q. Errores | Clasificador con códigos permitidos: auth, rate, uso explícito, catálogo, modelo, transporte, timeout, WebSocket, cancelación, estructura y desconocido. La clasificación detallada de transporte no sustituye todavía todos los códigos históricos de trabajos. |
| R. 401 | Registra `OPENCODE_AUTH`, pausa y conserva estado. No cambia cuentas. |
| S. 429 | Distingue restricción de solicitudes de límite explícito reportado. |
| T. Retry-After | Segundos o fecha HTTP en adaptador; la pausa conserva el plazo más restrictivo observado. |
| U. Pausa | Persistente por máquina; sin presuponer independencia entre conexiones. |
| V. Workers | Dos conexiones PostgreSQL observaron la misma pausa y no reclamaron la unidad pendiente. Los runners revalidan antes del envío. |
| W. Recuperación | Diagnóstico fresco, confirmación local, respeto del plazo y cero sesiones pendientes. La prueba completa el tercer trabajo sin repetir los dos aceptados. |
| X. Sesiones inciertas | Se conserva reconciliación existente y la negativa a levantar con sesiones sin confirmar. No se implementa importación de respuestas inciertas. |
| Y. Presupuesto | La prueba guarda 4 reservas, recupera solo la unidad pendiente y termina con 6. |
| Z. Métricas | Reservas, turnos por estado/tipo y plazas del Workspace. Reservas no son solicitudes HTTP ni facturación. Tokens y costes no medidos. |
| AA. Historial | `ProviderEvent` registra pausa, diagnóstico, autorización y recuperación bloqueada desde CLI. El panel muestra eventos globales sanitizados y los correlacionados con trabajos visibles del Workspace. Los eventos de sesión continúan en sus trabajos de origen. |
| AB. Credenciales | Proyección por lista permitida. La prueba comprueba que una clave de entrada o propiedad extra de diagnóstico no se expone. |
| AC. Operador | Identidad local de instalación. Ningún comando web modifica la configuración global ni autoriza la recuperación del proveedor. |
| AD. Aislamiento | ID de Workspace en perfiles y trabajo; membresía activa para lectura, OWNER para mutación. |
| AE. Interfaz | `/dashboard/settings/ai`, `/api/providers`, enlace desde navegación privada. |
| AF. Agent Manager | Mantiene selección heredada/explícita versionada; enlace al catálogo y revalidación en Worker. Sin lista individual de agentes afectados por desaparición de modelo. |
| AG. Orchestrator | Muestra pausa en el plan; mantiene presupuestos, síntesis y turnos. Registra procedencia del modelo en turnos nuevos. |
| AH. Migración | `20261204210000_provider_management`, aditiva: `ConnectionProfile`, `ProviderObservation`, `ProviderEvent`. |
| AI. Fixtures | Catálogos sintéticos, 401/429 y errores estructurados, perfiles, catálogo caducado y recuperación de tres unidades. |
| AJ. Diagnóstico real | OpenCode 2.4.3, `google`, `openai` y `opencode`; 50 modelos observados. `openai/gpt-6.2-sol` se validó como selección explícita para el diagnóstico. El predeterminado observado pertenecía a `opencode` y no se aceptó como sustituto bajo la política actual. 0 prompts. |
| AK. Unitarias | Clasificación y Retry-After; conteo en el artefacto final. |
| AL. PostgreSQL | Roles, idempotencia, dos conexiones, diagnóstico obsoleto y recuperación de la cola. Se conservan regresiones por familia de trabajo. |
| AM. Pruebas HTTP | OWNER/MEMBER, aislamiento, rechazo de campos de credenciales y comandos globales. |
| AN. Playwright | Navegación y pantalla de conexiones sin inferencia. |
| AO. Seguridad | No se consultó almacenamiento privado ni se cambió autenticación; no se accedió a repositorios reales. |
| AP. Typecheck, lint y build | Comandos, tiempos y códigos en `phase-08-final-regression.json`. |
| AQ. Auditoría | Tres entradas altas de `prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`, GHSA-7589-6fvf-x4pw / CVE-2026-121707. Effect 3.22.1 corrige; Prisma 7.10.1 sigue siendo el último 7.x y fija 3.20.0. |
| AR. Archivos | Adaptador y ModelResolver, pausa compartida en DB y runners, cola, servicios/API/panel de proveedores, migración, CLI, pruebas y documentación. |
| AS. Artefactos | Nueve `artifacts/phase-08-*.json`, lectura con `scripts/phase-08/verify-evidence.ts`. |
| AT. Comandos | Véase reproducción y procedimiento operativo. |
| AU. Problemas | El primer diagnóstico leyó un catálogo frío vacío; se unificó la resolución con el mismo snapshot observado. Se corrigieron los tipos del SDK y del formulario, y el enlace de navegación que bloqueó lint y build. HTTP y Playwright de esa pasada no pudieron iniciar porque faltaba el build. |
| AV. Decisiones | No se amplía la política de ejecución según el catálogo; no se vincula perfil y autenticación. |
| AW. Aceptación | Tabla de clasificación debajo. |
| AX. Limitaciones | Windows: TOCTOU, reparse points sin certificar, symlinks omitido por `EPERM`, sin aislamiento completo del SO. |
| AY. Fase 09 | Los estados y eventos persistidos son interfaces potenciales. No se implementa Pixel Office ni acceso remoto. |
| AZ. Estado final | Parcial: se conservan las funciones entregadas y se explicitan las brechas de recuperación y observabilidad. |

## Clasificación de aceptación

| Clasificación | Criterios |
|---|---|
| APROBADO | Gestores de perfiles y proveedores; perfiles descriptivos; matriz real; diagnóstico sin inferencia; catálogo dinámico; ModelResolver; selección explícita de agente y comportamiento heredado; sin sustitución automática; identidad y suscripción desconocidas; 401, 429 y plazo; pausa persistente y coordinación; conservación de resultados y presupuesto; dos plazas; métricas de reservas y turnos; cuotas no disponibles; operador separado; sin credenciales privadas ni rotación; interfaz; integración de orquestación; artefactos y documentación; cero prompts; repositorios reales bloqueados; Fase 09 no iniciada. |
| LIMITACIÓN ACEPTADA | Identidad verificable de OpenAI, suscripción, cuota y costes personales no están disponibles en la proyección. No se probó afinidad de sesión con autenticación. |
| BLOQUEADO | Recuperación integral: autorización local y recuperación de cola demostradas; falta un flujo de recuperación individual de Blackboard/orquestación para bloqueos producidos por una invocación, y una prueba nueva de recuperación integrada que cubra todas las familias. |
| BLOQUEADO | Vigencia detallada en Agent Manager y lista de planes afectados; preferencias de Workspace descriptivas, sin modelo predeterminado aplicado. |
| BLOQUEADO | Métricas completas de fallos, respuestas inválidas, reintentos, delegación y duración por familia; no se prueban tokens/costes por sesión en esta fase. |
| NO EJECUTADO | Nuevas inferencias, fallos reales deliberados, cambios de autenticación y repositorios reales. |

## Límites de la validación de recuperación

El caso nuevo usa dos clientes Prisma, un motor simulado y la cola real.
El 429 de este caso se entrega al servicio de pausa; no se genera una
limitación real. El runner de Project Analyzer conserva su prueba que
lanza un 429 simulado desde `prompt`; Ecosystem Analyzer conserva su
regresión de presupuesto y recuperación. No se suman estas regresiones
como si fueran una única prueba end-to-end de todas las familias.

Las garantías sobre resultados tardíos proceden de la regresión de leases
y revocación de 07.2 y se conservaron. Se impide levantar la pausa con un
lease vigente o cuando persiste una sesión propia, incluso con lease
vencido. Un lease expirado sin sesión no se considera una sesión activa;
se recupera por la cola y sus límites existentes.

## Reproducción

| Validación final | Resultado | Duración | Código |
|---|---|---:|---:|
| Docker / `db:check:test` | Dev y test saludables; `_test` confirmado | 0,9 / 1,2 s | 0 / 0 |
| Prisma generación / migraciones | Cliente 7.10.1, 16 migraciones en dev y test | 2,5 / 1,8 / 2,2 s | 0 / 0 / 0 |
| Typecheck / ESLint / build | Aprobados | 17,9 / 5,8 / 16,8 s | 0 / 0 / 0 |
| Unitarias | 142 aprobadas, 1 omitida (`EPERM`) | 2,0 s | 0 |
| PostgreSQL | 100 aprobadas | 244,9 s | 0 |
| HTTP | 19 aprobadas | 18,0 s | 0 |
| Playwright | 8 aprobadas | 41,8 s | 0 |
| Prueba dirigida posterior | 2 aprobadas en gestión de proveedores | 13,3 s | 0 |
| Verificadores | 55 históricos y 9 nuevos | Detalle en JSON | 0 |
| `npm audit` | Tres entradas altas | 3,0 s | 1 |
| `git diff --check` | Sin errores de espacios | 0,1 s | 0 |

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
npm audit
npm view prisma@7 version --json
npm view @prisma/config@7.10.1 dependencies.effect
git diff --check
npm exec -- tsx scripts/phase-08/verify-evidence.ts
```

Los verificadores de `phase-06`, `phase-06-1`, `phase-06-2`, `phase-06-3`,
`phase-07`, `phase-07-1` y `phase-07-2` se ejecutan sin volver a llamar a IA.
Para el diagnóstico local sin persistir en la base:
`npm exec -- tsx scripts/phase-08/provider.ts diagnose --evidence`.
Para regenerar los seis JSON simulados de la fase, establecer
`MAP_EXPORT_PROVIDER_EVIDENCE=1` para
`npm exec -- vitest run tests/integration/provider-management.test.ts`.
Para la administración real local y recuperación, véase
[el procedimiento de operador](../architecture/phase-08-provider-account-management.md#procedimiento-de-operador).
