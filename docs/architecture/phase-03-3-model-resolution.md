# Fase 03.3 — Selección de modelos del Analyzer

La sesión interactiva elige su modelo independientemente. El Worker crea sesiones
nuevas en `sandbox/analyzer-runtime/`; no copia una conversación ni la selección
de cuenta de la TUI. OpenCode combina configuraciones globales y de ubicación
(incluida la heredada del repositorio). El adaptador no accede a credenciales.

El administrador local configura `OPENCODE_MODEL=proveedor/modelo` en el entorno
del Worker o en su configuración local. El entorno del proceso prevalece sobre
el archivo de entorno cargado sin `override`. Si no hay selección explícita,
se consulta `model.default` para la misma ubicación y se revalida con
`model.list`. No hay fallback cuando un modelo explícito es inválido, inactivo
o desaparece. En esta fase solo se autoriza OpenAI; no hay catálogo interno
hardcodeado. La selección validada se envía en `session.create`, con una sesión
por rol y una política de denegación de herramientas para esas sesiones.

No se ofrecen mutaciones de configuración por HTTP. El administrador puede
consultar o refrescar el catálogo local sin consumir modelo mediante
`npm exec -- tsx scripts/phase-03/probe-model.ts`. El diagnóstico distingue
catálogo, predeterminado y selección; un catálogo válido no prueba generación.
La respuesta usada para el informe se verifica contra el modelo solicitado
cuando OpenCode informa identificador y proveedor. Los eventos y checkpoints
conservan el origen y la evidencia del modelo de cada etapa. Al cambiar el
modelo, se revalida el inventario de la forma habitual y se recalculan las
etapas de IA con entrada incompatible, dentro del presupuesto que quede.

El límite de pruebas es de doce prompts **propios**, con una comprobación
mínima, hasta cinco por fixture y una cancelación. El motor puede realizar
intentos de transporte no controlados por el cliente. Solo se contabilizan
como observados los eventos `session.retry.scheduled` que devuelve el log
oficial de las sesiones propias. Se conserva la pausa frente a 401/429 y el
respeto de Retry-After; no se rotan cuentas. Los roles y el acceso al disco
mantienen las restricciones de fases anteriores.
