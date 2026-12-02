# Multi-Agent Platform

## Visión

Plataforma local para registrar y analizar proyectos, formar equipos de agentes
según necesidades reales y coordinar trabajo secuencial, jerárquico, paralelo y
en red mediante Blackboard. La plataforma, el orquestador y el motor de
ejecución son componentes separados.

## Método por fases

- Implementar únicamente el alcance autorizado de la fase vigente.
- No avanzar a otra fase sin autorización expresa.
- Mantener decisiones, evidencia y limitaciones en `docs/reports/`.
- Al finalizar cada fase, ejecutar pruebas y generar un informe reproducible.

## Convenciones

- TypeScript estricto, ESM y Node.js 24 o superior.
- Dominio desacoplado de OpenCode mediante interfaces.
- Dependencias mínimas y versiones exactas.
- Estados explícitos y operaciones con timeout, cancelación y concurrencia limitada.
- Documentación y mensajes del proyecto en español.

## Seguridad

- Nunca leer, imprimir, copiar ni persistir tokens, contraseñas o credenciales.
- Delegar autenticación a OpenCode; no manipular su base de datos ni archivos internos.
- No acceder a repositorios empresariales durante la Fase 00.
- No hacer push, merge, despliegues, comandos destructivos ni cambios globales.
- Usar localhost para integraciones locales.
- El directorio de trabajo no equivale a un sandbox: aplicar permisos y controles del SO.
- No evadir límites, rotar cuentas automáticamente ni provocar agotamiento de cuota.

## Validación obligatoria

Antes de cerrar una fase deben ejecutarse `npm run typecheck`, `npm test` y las
pruebas aplicables. Las pruebas reales de modelos son explícitas y nunca forman
parte del conjunto unitario predeterminado.
