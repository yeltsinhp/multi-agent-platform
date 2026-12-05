# Fase 08 — Proveedores, perfiles y recuperación local

La [Fase 08.1](phase-08-1-universal-provider-recovery.md) añade recuperación
individual de colaboración y el Orquestador, impacto de catálogo y uso por familia.

## Fronteras de administración

OpenCode se descubre mediante `@opencode/client/service`. El adaptador
conserva loopback, rechazo de redirecciones, sandbox y propiedad de las
sesiones. La aplicación no tiene una copia de la autenticación. Durante el
diagnóstico no consulta `/api/credential`, no abre sesiones y no invoca
modelos. Solo conserva campos permitidos del catálogo, nunca cabeceras,
cuerpos de errores, configuración privada ni URL de descubrimiento.

El operador es la persona con acceso local al entorno de la instalación y
la identidad registrada de la máquina. Los controles globales son por CLI;
Better Auth autoriza la vista por Workspace. OWNER administra etiquetas
descriptivas y MEMBER consulta. Un perfil seleccionado es una anotación
local al Workspace, con una preferencia informativa. No es una credencial
ni altera el modelo de un plan. El motor no recibe el nombre del perfil.

`ProviderObservation` guarda una proyección acotada por máquina con fecha.
`ProviderEvent` registra transiciones sanitizadas de diagnóstico, pausa y
recuperación. `ConnectionProfile` guarda únicamente metadatos descriptivos
por Workspace, con un único seleccionado y archivado sin borrar registros.
`LocalMachine` sigue siendo la fuente de verdad para la pausa. `/api/providers`
proyecta solo trabajos del Workspace y observaciones de sus máquinas
registradas; no acepta destinos, operaciones de autenticación ni recuperación
global. Las vistas no consultan a OpenCode en cada solicitud.

## Modelo y recuperación

La política de ejecución existente autoriza OpenAI. El catálogo puede mostrar
otros proveedores sin habilitarlos. ModelResolver continúa aplicando, en
orden, modelo ya fijado en un turno aceptado del mismo participante y unidad,
modelo explícito de la versión de agente, `OPENCODE_MODEL` del Worker, y
predeterminado del motor. Un modelo fijado ausente no tiene sustituto
automático. El catálogo corresponde a la ubicación del runtime sintético,
no a todas las ubicaciones. Las preferencias descriptivas no intervienen
en esa precedencia.

Los errores 401 y 429 convergen en una transición transaccional de
`LocalMachine`. Un 429 sin plazo requiere intervención; un plazo informado
se usa como mínimo para volver a comprobar, no como cuota ni liberación
automática. El Scheduler conserva dos plazas. Pueden continuar análisis
locales y reconciliaciones legítimas; los prompts nuevos no disponen de una
cola aparte. Un fallo durante la invocación puede quedar bloqueado: la
plataforma no repite automáticamente una solicitud de resultado incierto.

## Procedimiento de operador

1. Desde la instalación, ejecutar
   `npm exec -- tsx scripts/phase-08/provider.ts pause` si se necesita una
   ventana de mantenimiento. Si el motor ya está pausado, se conserva el
   motivo y el plazo existente.
2. Esperar el drenaje. Los Workers habituales pueden reconciliar sus
   sesiones registradas; no se debe detener el servidor compartido ni
   interrumpir sesiones ajenas. Si la inactividad no se confirma, mantener
   la pausa.
3. Resolver la causa legítima en OpenCode. Para autenticación usar
   [`/connect`](https://opencode.ai/docs/cli/providers/) y seguir el método
   que ofrezca OpenAI. Las etiquetas de la plataforma no cambian la cuenta.
   Ante 429 esperar el plazo informado, si lo hay, y resolver la restricción
   sin alternar cuentas.
4. Ejecutar `npm exec -- tsx scripts/phase-08/provider.ts diagnose`.
   Confirmar servicio y modelo presente. Un catálogo disponible no demuestra
   autenticación efectiva.
5. Ejecutar `npm run analyzer:resume -- --confirm` desde la instalación solo
   tras solucionar la causa. Vuelve a diagnosticar, exige que se haya
   cumplido `Retry-After` y que no queden sesiones propias pendientes, y
   deja un evento. El desbloqueo global habilita la cola: no revoca requisitos
   de OWNER, consentimiento, acceso, digest, presupuesto ni modelo.
6. Para análisis que ya quedaron bloqueados, revisar las acciones
   existentes de recuperación individual. Un plan pausado manualmente
   necesita también reanudación de OWNER. Los resultados aceptados y el
   presupuesto registrado permanecen. Si un resultado es incierto, no
   repetirlo ni cambiar el modelo para reutilizar una aprobación anterior.

El historial permite una interfaz futura sin dar acceso a la credencial.
No se añade infraestructura ni se inicia Fase 09. Continúan las restricciones
de repositorios reales, TOCTOU, reparse points y aislamiento del SO.
