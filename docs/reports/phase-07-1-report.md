# Fase 07.1 — Informe A–AR

**Resultado: avance funcional verificado sobre fixtures, cierre parcial.**
El probe real completó una transferencia entre dos proyectos con revisión
independiente. Quedan por demostrar extremos de la matriz de revocación y la
evaluación independiente por criterio. La Fase 08 no se inició.

| Sección | Resultado |
|---|---|
| A — Alcance | Se amplió el orquestador híbrido de Fase 07 en los servicios existentes de planificación, Blackboard y Worker. |
| B — Punto de partida | La línea base verificó 40 artefactos de Fases 06–07 y pasó unitarias e integración. El build de esa ejecución encontró el esquema cambiado con cliente previo; la generación y el build posterior pasaron. |
| C — Entorno | npm Workspaces, TypeScript, Next.js, PostgreSQL local y Prisma. Ejecuciones solo en `_test` con fixtures. |
| D — Objetivo | Se admite un objetivo explícito o se infiere mediante una coincidencia única de nombre o slug. La intención decide si expandir y en qué dirección; los casos ambiguos requieren decisión del OWNER. El probe real usó ID explícito. |
| E — Dirección | Una arista `A → B` significa que A depende de B. En impacto aguas abajo se buscan consumidores. |
| F — Impacto directo | El consumidor directo tiene un camino confirmado de dos nodos y su autorización se registra aparte. |
| G — Impacto transitivo | El candidato transitivo conserva su camino de tres nodos. No se ejecutó porque no obtuvo autorización. |
| H — Candidatos inciertos | Aristas pendientes u obsoletas no justifican unidades; se informa incertidumbre. |
| I — Exclusiones | El proyecto independiente figura excluido y la referencia externa figura sin autorización. |
| J — Proveniencia | Se registran ID y versión del grafo, relaciones, informe de impacto coincidente y evidencia fijada por digest. |
| K — Autorización de alcance | El OWNER agrega un candidato vigente a la tarea y vuelve a proponer; una arista no concede acceso. |
| L — Catálogo | La selección usa asignaciones habilitadas y versiones publicadas de Agent Manager. |
| M — TeamManifest | Se valida el digest del manifiesto y que las versiones del agente y de los enlaces habilitados coincidan. El probe real no activó skills; no aporta evidencia de un tránsito con skills no vacías. |
| N — Justificación | La propuesta incluye responsabilidades y explica ausencia de informe, autor o revisor. La afinidad se estima con coincidencias de texto. |
| O — Materialización | El fixture partió de cero participantes; la aprobación incorporó cuatro de manera transaccional. |
| P — Aprobación | Se vincula al digest exacto del plan y sus participantes. Se conserva el control de versiones previo. |
| Q — Consentimiento | La aprobación no inicia la ejecución. `start` exige consentimiento y los receptores requieren comparticiones separadas. |
| R — Planes | Un análisis aislado puede tener una raíz; una revisión de impacto incluye una dependencia hacia el resultado de origen. La planificación no consumió prompts. |
| S — Scheduler | Utiliza la cola, el lock `30303`, las dependencias y el máximo global de dos cupos. |
| T — Transferencia | El segundo proyecto recibió los IDs exactos de hallazgo y revisión aceptados del primero; el contexto enviado y su digest quedaron persistidos. |
| U — Acceso a evidencia | El contexto verifica destinatario, proyecto y digest para cada publicación y evidencia requerida. |
| V — Delegación | El caso simulado ejecutó inicial, hijo y continuación por el Worker. La continuación recibió el resultado del hijo. |
| W — Cupo del padre | La unidad inicial termina y libera su lease antes de reclamar el hijo. Este flujo representa la espera mediante el DAG; no suspende y recupera un turno vivo. |
| X — Límites | Validación de destino aprobado, una solicitud por unidad, máximo de dos saltos de delegación y dos rondas semánticas. |
| Y — Red | La prueba vinculó `QUESTION` y `ANSWER` por ID y correlación, con un receptor explícito. El `ANSWER` registra el borrador; la continuación usa el resultado aceptado. |
| Z — Reproducción | `requestKey` determinista y publicación transaccional. Falta una prueba de replay específica durante la coordinación. |
| AA — Pausa | Se observó `PAUSE_REQUESTED` con unidad activa y `PAUSED` tras el drenaje; no se reclamó el dependiente mientras estaba pausado. |
| AB — Reanudación | El OWNER reanudó, conservó las dos reservas previas y ejecutó solo la unidad pendiente. |
| AC — Proveedor | El estado de pausa de máquina es independiente. El runner reconcilia la sesión propia antes de permitir progreso; el probe no recibió `401` ni `429`. |
| AD — Revocación | Se probaron ocho controles con el motor simulado durante un turno: membresía, proyecto, participante, asignación, consentimiento, compartición, grant y permisos. El snapshot de permisos inválido bloquea, pero el diagnóstico actual lo clasifica como `MODEL_STRUCTURE_INVALID`. |
| AE — Frontera concurrente | Se comprueban autorizaciones al publicar dentro de la transacción. Hay casos de membresía revocada antes de claim y de revocación de la relación de delegación tras generar y antes de publicar. Sigue pendiente el cruce exhaustivo de cada control y momento, incluida la carrera de commit. |
| AF — Sesiones ajenas | Los casos de revocación conservaron la sesión ajena del motor simulado y no persistieron publicaciones tardías. |
| AG — Síntesis | PostgreSQL conserva alcance, evidencia, hallazgos, revisiones, decisiones, conflictos, limitaciones y criterios pendientes. |
| AH — Criterios | La síntesis deriva la satisfacción del veredicto global de la unidad. No hay un veredicto separado por criterio ni una síntesis garantizada para todo DAG bloqueado con dependientes aún pendientes. |
| AI — Conflictos | El scheduler considera los bloqueos existentes en Blackboard y la síntesis consulta los conflictos de las claves del plan. |
| AJ — Primer intento real | `cmx9c9w4q0024h0w3ml9kyomv`: dos prompts, revisión pidió cambios y la unidad se bloqueó por `MODEL_REQUEST_LIMIT`. El sucesor no ejecutó. |
| AK — Intento real completado | `cmx9cbmqw002440w3kk12go6v`: cuatro prompts, dos proyectos, dos hallazgos aprobados independientemente. |
| AL — Hallazgo real | El contrato exige conservar `0042` como texto; el productor también respalda `A-17`. La evidencia del consumidor no verifica `A-17` ni la compatibilidad en ejecución. |
| AM — Presupuesto | Seis prompts propios acumulados, seis sesiones distintas, pico uno a nivel de adaptador, cero de planificación; no se repitieron los probes aprobados de Fase 07. |
| AN — Migración | `20261204190000_orchestration_pause_synthesis` agrega `pausedAt` y `synthesis`; aplicada en dev y test. |
| AO — Interfaz | El panel de orquestación de la tarea muestra alcance, autorización de candidatos, pausa y síntesis. |
| AP — Evidencia | Nueve artefactos nuevos; el verificador local cruza identidades, digests, caminos, publicaciones, revisiones y sesiones sin IA. |
| AQ — Riesgos | Auditoría: tres entradas altas derivadas de `GHSA-7589-6fvf-x4pw` por Prisma/Effect. Continúan los límites de aislamiento de Windows para repositorios reales. |
| AR — Decisión | Avance verificado; no hay base para declarar cierre funcional completo de Fase 07.1 ni avanzar a Fase 08. |

## Artefactos y reproducción

En `artifacts/`, prefijo `phase-07-1-`, extensión `.json`:

1. `scope-inference`
2. `dynamic-agent-selection`
3. `dependent-unit-transfer` — OpenCode y PostgreSQL, conserva ambos intentos.
4. `coordinated-delegation`
5. `network-requests`
6. `pause-resume`
7. `revocation-matrix`
8. `final-synthesis`
9. `prompt-budget` — intervalos observados en el adaptador, no en el proveedor.

Los otros siete archivos proceden del Worker con motor simulado y PostgreSQL.
La verificación no reinicia los probes ni necesita el proveedor:

```powershell
npm exec -- tsx scripts/phase-07-1/verify-evidence.ts
foreach ($phase in @('06','06-1','06-2','06-3','07')) {
  npm exec -- tsx "scripts/phase-$phase/verify-evidence.ts"
}
```

En el probe completado, `unit-1` publicó `cmx9cbsd6002a40w3hburazbk`
con revisión `cmx9cby8e002d40w3bztsd9jk`. Ambas publicaciones aparecen
en el contexto persistido del trabajo de `unit-2`, cuyo hallazgo
`cmx9cc4qf002e40w3erph29c3` recibió la revisión `cmx9ccb05002h40w3gfimm8xh`.
El verificador vuelve a calcular los digests de los contextos y contrasta
el contenido del hallazgo, el veredicto y el ID de la publicación revisada.

La prueba dirigida se reproduce con
`npm exec -- vitest run tests/integration/orchestration-dynamic.test.ts`.
El ajuste `MAP_EXPORT_DYNAMIC_EVIDENCE=1` regenera los archivos simulados con
IDs nuevos; la verificación ordinaria usa los archivos conservados.

La regresión se ejecuta en este orden para evitar que los procesos compartan
fixtures activos de `_test`:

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
git diff --check
```

La regresión final pasó typecheck, lint, build, 129 unitarias, 85 de
integración, 17 HTTP y 6 de Playwright. Los dos healthchecks de Docker
pasaron, dev y test quedaron en 14 migraciones y `git diff --check` no
detectó errores de espacios. Los verificadores comprobaron los 40
artefactos anteriores y los nueve de esta fase.

La comprobación de symlinks sigue omitida por `EPERM` en Windows. La auditoría
reporta `prisma@7.10.1 → @prisma/config@7.10.1 → effect@3.20.0`; la corrección que
propone `npm audit fix --force` implica bajar a Prisma 6 y no se aplicó.

## Resumen compartible

En fixtures, el orquestador propuso un equipo sin participantes preinscritos,
requirió aprobación exacta del OWNER y transfirió un resultado revisado entre
dos proyectos. La evidencia real cubre dos intentos y seis prompts acumulados.
El Worker también demostró delegación coordinada, preguntas dirigidas,
pausa con drenaje y ocho revocaciones durante generación con motor simulado.
Quedan brechas en carreras de revocación y verificación por criterio; la fase
permanece abierta.

[Arquitectura](../architecture/phase-07-1-fixture-orchestration.md) ·
[Verificador sin IA](../../scripts/phase-07-1/verify-evidence.ts)
