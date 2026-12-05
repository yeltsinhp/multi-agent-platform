# Visión universal de producto

## Alcance

Multi-Agent Platform administra cualquier proyecto de software sin depender de
los proyectos, empresas, lenguajes o frameworks actuales del usuario. Un
Workspace puede representar una empresa, cliente, equipo, espacio personal,
investigación o cualquier agrupación. Los ejemplos de ecosistemas son
ilustrativos y nunca se crean ni codifican como reglas.

## Principios

- **Technology Agnostic:** admite tecnologías conocidas, desconocidas y futuras.
- **Architecture Agnostic:** admite arquitecturas simples, distribuidas, mixtas
  o personalizadas.
- **Provider Agnostic:** el dominio no depende de OpenCode u otro proveedor.
- **Multi-Workspace / Multi-Project:** aislamiento entre espacios y recursos.
- **Dynamic Agents / Skills:** se derivarán de evidencia del proyecto.
- **Non-invasive:** registrar no implica leer, ejecutar ni modificar.
- **Extensible y Security First:** nuevos tipos no requieren rediseñar el núcleo.

## Capas

1. **Plataforma:** identidad, Workspaces, membresías, proyectos, UX y políticas.
2. **Orquestador futuro:** planes, dependencias, colas, límites y Blackboard.
3. **Motor de ejecución:** OpenCode inicialmente, reemplazable por contrato.

La identidad de usuarios, Workspaces, proyectos y agentes es independiente de
la cuenta del modelo. OpenCode gestiona cuentas y tokens; la selección permanece
manual mediante `/connect`.

## Implementado

- Fase 00/00.1: POC OpenCode, sesiones, concurrencia, Blackboard, cancelación y
  recuperación.
- Fase 01: Next.js, PostgreSQL, Prisma, Better Auth, acceso privado y diagnóstico.
- Fase 02: Workspaces, OWNER/MEMBER, contexto activo, proyectos universales,
  clasificación declarativa abierta, rutas sintácticas, archivado y aislamiento.
- Fase 03–03.3 (aprobada sobre fixtures): identidad local, autorización, inventario y análisis sobre
  fixtures sintéticos, Worker e historial. Los repositorios reales permanecen
  bloqueados hasta validar controles físicos adicionales.
- Fase 04: ecosistemas en cada Workspace, nodos de proyecto y sistemas
  externos, relaciones dirigidas, historial de evidencia, grafo navegable y
  análisis de impacto determinista e inteligente sobre fixtures.
- Fase 05: definiciones configurables de agentes, subagentes y skills;
  versiones inmutables, asignaciones explícitas, manifiesto de equipo y
  exportación administrativa confinada al sandbox.
- Fase 06: Blackboard persistente por tarea, participantes con versiones
  fijadas, comunicación estructurada y validación acotada del protocolo en
  el Worker. La planificación general queda para una fase posterior.
- Fase 06.1: revisión de una publicación exacta, correcciones inmutables,
  conflictos de decisión con autorización humana, turnos persistidos y
  verificación de revocación en fixtures.
- Fase 06.2: revisión multiproyecto con evidencia autorizada, conjuntos de
  conflicto versionados y lectura compatible de turnos del Blackboard.
- Fase 06.3: reanudación comprobada de turnos legados y aceptación
  transaccional de propuestas de participantes concurrentes en fixtures.
- Fase 07: planes versionados, aprobación humana y reclamación por
  unidad sobre el Blackboard, con verificación independiente y
  concurrencia compartida. La validación y el alcance pendiente se
  detallan en el [informe de Fase 07](../reports/phase-07-report.md).
- Fase 07.2: criterios individuales y síntesis de ejecuciones bloqueadas,
  parciales y pausadas sobre fixtures. Véase la
  [arquitectura de consolidación](phase-07-2-orchestrator-completion.md).
- Fase 08: diagnóstico sin inferencia, catálogo de modelos y perfiles
  descriptivos. La autenticación y la gestión de cuentas permanecen en
  OpenCode; la recuperación global se autoriza localmente.
- Fase 08.1: recuperación individual en el Workspace, impacto de catálogo
  y métricas por familia en el panel existente.

## Análisis futuro

El Universal Project Analyzer deberá descubrir con evidencia lenguajes,
frameworks, versiones, módulos, arquitectura, patrones, dependencias,
integraciones, reglas de negocio, documentación, AGENTS.md, agentes, skills,
MCP, pruebas, infraestructura, CI/CD y riesgos. Admitirá proyectos vacíos, sin
Git, monorepos, tecnologías desconocidas e información incompleta. Cuando no
exista evidencia suficiente registrará `UNKNOWN`.

Registrar una ruta no autoriza este análisis. La autorización de Fase 03 exige
una acción local y se restringe a fixtures.

## Multiproyecto

El Ecosystem Analyzer relaciona proyectos y sistemas externos dentro del
Workspace, admite componentes sin conexión y distingue las relaciones
declaradas, detectadas, revisadas y obsoletas. Analiza contratos, consumidores
directos y transitivos e impacto potencial a partir de informes existentes.

React Flow es una vista de las relaciones persistidas. Pixel Office pertenece a
fases futuras. Un informe de impacto puede recomendar inspección, validación o
pruebas; no concede permisos de escritura ni inicia tareas.

## Seguridad y ejecución

Los repositorios permanecen locales. Los controles de aplicación, permisos de
OpenCode y permisos del SO son capas distintas; solo el SO constituye aislamiento
real. El adaptador continúa restringido a `sandbox/`. Un acceso remoto futuro
requerirá un puente local autenticado sin copiar repositorios completos.
