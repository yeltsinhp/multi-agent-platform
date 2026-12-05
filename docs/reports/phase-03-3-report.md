# Fase 03.3 — Resolución de modelos y validación real del Analyzer

Fecha: 2026-12-03. Alcance: desarrollo local y fixtures sintéticos. Resultado:
**validación funcional con IA real y cancelación confirmada; pendiente de revisión humana**.

### A. Resultado

El mismo servicio OpenCode que utiliza el Worker resolvió y ejecutó
`openai/gpt-6.2-sol`. Dos fixtures obtuvieron informes con verificación
independiente, y una ejecución separada terminó en `CANCELLED` con el lease
liberado. Se iniciaron 10 de los 12 prompts autorizados.

### B. Punto de partida

Se revisaron el estado de Git, la configuración operativa, los scripts, las
interfaces instaladas y los informes de Fases 03, 03.1 y 03.2. El árbol ya
contenía cambios de fases anteriores; se conservaron.

### C. Evidencia histórica

Fase 03 registró un `429` del proveedor. Fase 03.1 consolidó pausa,
cancelación y recuperación. Fase 03.2 probó seis cortes y escenarios de
recuperación sin modelo real y documentó la ausencia del modelo antiguo.
Sus sesiones, artefactos y resultados simulados no se contabilizan en 03.3.

### D. Versiones y servicio

Node.js 24.14.0, OpenCode y `@opencode/client` 2.4.3, Prisma 7.10.1,
Vitest 4.1.12, Playwright 1.65.2 y Next.js 16.4.6. OpenCode se descubrió
mediante el SDK oficial; el servicio observado estaba en `127.0.0.1:19474`.

### E. Por qué diferían la TUI y el Worker

La TUI conserva la selección de su propia sesión. El Worker crea sesiones
nuevas en `sandbox/analyzer-runtime/`. El ajuste heredado del proyecto
contenía `openai/gpt-5.6-sol`, ausente del catálogo actual. Una sesión
interactiva con otro modelo no cambia esa configuración ni se comparte con
el Worker.

### F. Inventario de configuraciones y literales

Se quitó el modelo obsoleto de `opencode.jsonc`, `.env.example` y del probe
de cancelación de Fase 00. Las referencias en informes son históricas. Las
pruebas de resolución usan identificadores sintéticos; `openai/gpt-6.2-sol`
figura como selección del operador y evidencia, no como valor implícito
del código.

### G. Catálogo efectivo

Se consultaron `/api/model` y `/api/model/default` en la ubicación exacta
del Analyzer; se listaron 49 entradas, 20 de OpenAI. `openai/gpt-6.2-sol`
apareció habilitado con el nombre GPT-6.2 Sol. En la captura posterior al
cambio de configuración, el predeterminado del servicio fue
`opencode/seaglass-alpha-free`. El Analyzer lo rechaza por política de
proveedor; así se evita que dejar la variable vacía cambie a ese modelo.

### H. Contratos verificados

Se contrastaron la [documentación V2](https://opencode.ai/docs/) y el
[OpenAPI](https://opencode.ai/docs/openapi.json) con el SDK instalado. En
2.4.3, los resultados reales de catálogo llegaron como `{location, data}`;
el resolver valida el contenido antes de usarlo. `session.create` admite
modelo explícito y permisos de sesión.

### I. Precedencia

`OPENCODE_MODEL` tiene prioridad; si está vacío se valida el predeterminado
de OpenCode de la misma ubicación. Se consulta el catálogo en cada
resolución. No se sustituye una selección inválida, ausente, duplicada,
deshabilitada, obsoleta o perteneciente a un proveedor no autorizado.

### J. Ajustes y operación

Ajustes explica quién puede seleccionar el modelo y cuándo se valida. El
operador local usa su entorno y el diagnóstico CLI, sin mutaciones de
configuración por HTTP. MEMBER no puede cambiar el modelo compartido.

### K. Proveniencia

Se registra selección solicitada y resuelta, origen, hora, etapa y sesión.
La identidad efectiva se toma de la respuesta si está disponible; una
discrepancia bloquea el informe. Para A, la identidad efectiva es evidencia
de las sesiones propias; la hora de resolución mínima no es la de sus
etapas. Los eventos de B conservan la selección por etapa.

### L. Recuperación

El modelo resuelto pasa a formar parte de la compatibilidad de cada
checkpoint de IA. Un cambio de identidad exige recalcular las etapas
incompatibles con el presupuesto restante. Los eventos anteriores
conservan su proveniencia y el inventario sigue sujeto a su propia
revalidación. La regresión con modelo simulado verificó ambos caminos.

### M. Consentimiento y aislamiento

Los probes usaron autorización local y consentimiento separado para
transmitir evidencia sintética. Las lecturas se limitaron a
`sandbox/analyzer-fixtures/`; las sesiones se ubicaron bajo `sandbox/`.
Las sesiones fijadas deniegan herramientas y el contenido de los fixtures
se trata como datos no confiables. Las pruebas HTTP y Chromium comprobaron
el acceso por Workspace y rol.

### N. Prompt mínimo

Sesión `ses_dc4409378ffeV1AtIqbQhwxXYG`: el prompt aprobado obtuvo
exactamente `OPENCODE_ANALYZER_OK` en 1.841 s, modelo efectivo
`openai/gpt-6.2-sol`. El intento previo falló en la lectura del catálogo
antes de crear sesión o iniciar un prompt.

### O. Fixture A — entrada

`package.json` declara Express 5.1.0; `src/server.ts` aporta evidencia
estática de `GET /books` y su respuesta JSON `[]`. TypeScript se detectó
por extensión. El manifiesto indica ecosistema Node.js, sin demostrar
instalación, runtime ni disponibilidad de la ruta.

### P. Fixture A — salida

`COMPLETED`, `APPROVED`, tres prompts y tres sesiones. El probe terminó
con código 0. Como su marcador de stdout no se capturó, los resultados
y el inventario referenciado se recuperaron de los contextos de esas
sesiones. PostgreSQL limpió la fixture al terminar. El tiempo de
conversación observado fue 27.204 s; no se recuperó el tiempo total del
Worker. A se ejecutó antes del ajuste al prompt de verificación de B.

### Q. Fixture B — entrada

`package.json` declara React 19.3.1; `src/App.tsx` muestra un componente
con texto estático. Las etiquetas observadas fueron React y TSX. La
arquitectura global quedó desconocida.

### R. Fixture B — primer intento

Tras dos prompts, el verificador extendió su revisión al inventario y
devolvió `CHANGES_REQUESTED`, valor fuera del contrato. El Worker falló
con `MODEL_CONTRACT_INVALID`, sin generar propuestas ni consumir la
etapa de Architect. Se delimitó la verificación a los hallazgos y se
incluyó el esquema JSON exacto de Zod, conservando la validación.

### S. Fixture B — segundo intento

`COMPLETED`, `APPROVED`, tres prompts, tres sesiones y 27.111 s de Worker.
Los dos intentos sumaron cinco prompts. Los eventos y resultados
persistidos se exportaron antes de la limpieza de la fixture.

### T. Roles y sesiones independientes

| Rol | A | B aprobado |
|---|---|---|
| Project Analyst | `ses_dc43e30ddffeF06OZH5fget8jE` | `ses_dc43c4822ffeVO2pYKyCbVJxaV` |
| Project Verifier | `ses_dc43e105cffet942aqLgUAEBcN` | `ses_dc43c2850ffepvyPe1k51MmqJ0` |
| Agent Architect | `ses_dc43dff73ffexBtwASNBGVaASi` | `ses_dc43c19beffewUI2CjnG5xk4J0` |

El verificador recibió los hallazgos ya persistidos y sus evidencias.
Architect recibió los hallazgos aprobados. Se usó GPT-6.2 Sol en las seis
sesiones.

### U. Comparación de arquitectura

A aporta una interfaz HTTP y un contrato de respuesta verificable en
`src/server.ts`. B aporta un componente de interfaz y una dependencia
declarada. Ninguna fixture permite afirmar una arquitectura global,
instalación de dependencias o comportamiento en ejecución.

### V. Recomendaciones de A

`mantenimiento-http` y `revision-contrato-books` corresponden a la
evidencia del manejador, `ev-d0dd215ca3368eaa`, y el manifiesto,
`ev-2dfad58cb8b29ccf`. Son propuestas de revisión estática.

### W. Recomendaciones de B

`responsable-interfaz` y `verificar-dependencia-declarada` corresponden
al componente, `ev-750277e2c6cb9f79`, y el manifiesto,
`ev-eb277d16c7d8bfb5`. Ninguno de los informes justificó subagentes.
Las recomendaciones quedaron como datos; no se instalaron ni ejecutaron.

### X. Cancelación del Worker

La ejecución `cmx7i2vgw0006dkw3nluyakbd` observó activa su sesión
`ses_dc43b9550ffeWQNrwJCAo3bj7N` y solicitó cancelación a través del
servicio de aplicación. OpenCode confirmó la interrupción. PostgreSQL
conservó `CANCELLED`, `activeSessionId` liberada por el Worker y lease
liberado; un nuevo procesamiento del mismo claim no inició otro prompt.
Se consumió un prompt y el Worker tardó 925 ms.

### Y. Presupuesto y concurrencia

Diagnóstico 1; A 3; B 2 + 3; cancelación 1: **10/12**. A, B y
cancelación se ejecutaron en secuencia; hubo una generación real a la vez.
Cada etapa tuvo timeout y cada análisis un límite persistido de prompts.
Los comandos de fase reservan su ejecución antes de iniciar generación
para evitar repetir un gasto desconocido.

### Z. Reintentos del motor

Se observaron cero eventos `session.retry.scheduled` en el log de las
sesiones propias. El SDK permite acotar la espera e interrumpir una
sesión propia; no se identificó un control público por prompt que
garantice desactivar todos los reintentos internos. La cifra observable
no equivale a un recuento completo de solicitudes al proveedor.

### AA. Pausas y errores

No hubo `401`/`429` durante estos probes ni se levantó una pausa previa.
La ejecución real se hizo en PostgreSQL `_test` con identidades
aisladas; `.local/machine.json` no existía en la instalación de
desarrollo. El Worker conserva checkpoints, pausa de máquina y
Retry-After ante un bloqueo reconocido del proveedor. El diagnóstico
fallido impide iniciar la secuencia de fixtures desde el comando de fase.

### AB. Regresión sin IA

El guard de `_test`, Docker Compose y ambos healthchecks pasaron. Se
generó Prisma y se verificaron siete migraciones dev/test sin pendientes.
Pasaron typecheck, lint, 109 unitarias, 27 de integración, build,
11 HTTP, 1 Chromium y `git diff --check`. La prueba de symlink que requiere
privilegios de Windows sigue omitida por `EPERM`. Un lanzamiento
superpuesto de regresiones coincidió con un `ERR_CONNECTION_REFUSED`
en Chromium; la corrida final secuencial pasó.

### AC. Auditoría de dependencias

`npm audit` devolvió código 1 con tres entradas altas de la misma cadena:
`prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`
(`GHSA-7589-6fvf-x4pw`, `CVE-2026-121707`). No se forzó una actualización
ni se aplicó un override sin validar. La excepción existente se limita
al desarrollo local.

### AD. Reproducción

Para refrescar el catálogo sin prompts:

```powershell
$env:OPENCODE_MODEL='openai/gpt-6.2-sol'
npm exec -- tsx scripts/phase-03/probe-model.ts
```

Los probes reales usados fueron `probe-model.ts --prompt` y
`npm run probe:analyzer:consolidation -- --confirm --phase-03-3`, con
`MAP_REAL_ANALYZER_PROBE=1` y PostgreSQL `_test` migrado. La fase ya
consumió su ventana de prueba: los artefactos existentes se protegen
contra reejecuciones automáticas. El segundo intento de B se ejecutó
directamente en el harness del Worker con límite restante de tres.

### AE. Artefactos

- [Resolución](../../artifacts/phase-03-3-model-resolution.json)
- [Prompt mínimo](../../artifacts/phase-03-3-minimal-prompt.json)
- [Fixture A](../../artifacts/phase-03-3-analyzer-fixture-a.json)
- [Fixture B](../../artifacts/phase-03-3-analyzer-fixture-b.json)
- [Comparación](../../artifacts/phase-03-3-architecture-comparison.json)
- [Cancelación](../../artifacts/phase-03-3-cancellation.json)
- [Presupuesto](../../artifacts/phase-03-3-prompt-budget.json)

### AF. Limitaciones y decisión

Se justifica el cierre funcional para fixtures, sujeto a revisión humana.
Continúan bloqueados los repositorios reales: siguen pendientes el
aislamiento del sistema operativo y la certificación de TOCTOU y
reparse points en Windows. La prueba con PostgreSQL `_test` verificó el
runner del Worker y su Blackboard, con identidades de fixture.

### AG. Resumen compartible

Fase 03.3 validó GPT-6.2 Sol en el servicio y directorio del Analyzer.
Dos fixtures sintéticos produjeron informes aprobados con Analyst,
Verifier y Architect independientes. La cancelación real dejó el
Worker en `CANCELLED` con el lease liberado. Se usaron 10 de 12 prompts,
sin nuevos `401`/`429`. La evidencia queda para revisión; Fase 04 no se
inició.
