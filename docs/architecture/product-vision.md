# Visión de producto

## Alcance

Multi-Agent Platform administrará monolitos, API REST, frontends, microservicios,
wrappers, librerías, proyectos independientes y ecosistemas relacionados,
manteniendo repositorios en el equipo del usuario. Empresas y proyectos tendrán
contextos aislados.

## Capas

1. **Plataforma:** identidad, empresas, proyectos, UX, auditoría y políticas.
2. **Orquestador:** planes, dependencias, colas, límites, Blackboard y recuperación.
3. **Motor de ejecución:** OpenCode inicialmente, reemplazable por un contrato.

La identidad de agentes, proyectos y skills no depende de la cuenta del modelo.
OpenCode conserva inicialmente la gestión de cuentas autorizadas; la plataforma
no almacena tokens.

## Orquestación híbrida

- Secuencial para dependencias estrictas.
- Jerárquica con orquestadores y subagentes.
- Paralela con límites explícitos y tareas independientes.
- En red mediante Blackboard global de ecosistema, local de proyecto y efímero de ejecución.

Los agentes y skills se seleccionarán dinámicamente después de analizar el
proyecto. No se crearán roles duplicados o innecesarios.

## Multiproyecto e impacto

Un grafo dirigido representa consumos entre proyectos. Analizar un proyecto no
implica modificarlo. El plan debe distinguir repositorios inspeccionados,
afectados y finalmente modificados. Ejemplo: frontend → MG → RA → API externa.

## Seguridad y ejecución

Los repositorios permanecen locales. Se aplicarán permisos de herramientas,
allowlists, límites de tiempo/concurrencia/reintentos, auditoría, procesos
aislados y, cuando corresponda, Git Worktrees. Un directorio de trabajo no es
un límite de seguridad. El acceso remoto futuro usará un puente local autenticado,
sin copiar repositorios completos al servidor.

## Recuperación

Las tareas persistirán estados, eventos, artefactos y dependencias. Una ejecución
interrumpida recuperará su contexto desde Blackboard y verificará efectos antes
de continuar.

## Evolución futura

Next.js, PostgreSQL, Prisma, Better Auth, React Flow y una interfaz Pixel Office
con PixiJS pertenecen a fases posteriores. Pixel Office será una visualización,
no la fuente de verdad de ejecución.
