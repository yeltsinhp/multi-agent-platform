# Fase 03 — Project Analyzer

**Estado: PARCIAL.** El inventario e historial funcionan con fixtures de Windows.
Los repositorios reales permanecen bloqueados.

La [consolidación 03.1](phase-03-1-security-recovery.md) describe los controles
y la política de recuperación vigentes cuando difieren de esta fase inicial.
La [resolución de modelos 03.3](phase-03-3-model-resolution.md) documenta la
selección efectiva para las sesiones nuevas del Worker.

## Componentes y frontera de confianza

`apps/web` autentica con Better Auth y comprueba Workspace, rol y proyecto.
Next.js solicita permisos y encola; nunca abre directorios de proyectos. El
comando local de PowerShell consulta la solicitud vigente y el proyecto
registrado. Solo admite subdirectorios directos de `sandbox/analyzer-fixtures/`.
`--verify-only` conserva la solicitud pendiente; `--allow-ai` requiere que la
solicitud también incluya consentimiento. La autoridad es el operador local con
acceso al proceso y a PostgreSQL. El digest detecta cambios en el vínculo de la
autorización; no es una firma ni protege contra administradores de la base.

La identidad aleatoria vive en `.local/machine.json`, se refleja en
`LocalMachine` y es compartida por CLI y Worker. El Worker valida el identificador
antes de reclamar y ejecutar. Copiar ese archivo copia la identidad; no contiene
identificadores de hardware. Otras plataformas requieren validadores y pruebas
de filesystem específicos; no se habilitan por inferencia.

## Lectura e inventario

La verificación revisa componentes con `lstat`, normaliza con `realpath`, rechaza
alias, raíces amplias y ubicaciones protegidas, y vincula ruta, dispositivo,
archivo y fecha de creación. El escáner comprueba contención y metadatos antes
de leer un archivo; comprueba el descriptor antes y después, y rechaza enlaces
detectables y archivos con más de un enlace duro. Hay límites de profundidad
(12), archivos (2.000), entradas (8.100), fichero (512 KiB) y lectura (5 MiB).
Las comprobaciones de Node no son equivalentes a abrir por handles anclados a
cada directorio. No se verificaron todos los tipos de reparse point ni unidades
mapeadas, y existe una ventana entre comprobación y apertura. Por ello la CLI y
el Worker rechazan raíces fuera del sandbox de fixtures, incluso con una fila de
permiso en PostgreSQL.

Se excluyen dependencias, material generado, secretos por nombre o patrón,
binarios y configuraciones de credenciales conocidas. La heurística no garantiza
eliminar todos los secretos. No se guardan fragmentos fuente en PostgreSQL; se
conservan rutas relativas, digests, versiones declaradas y resultados acotados.
Los metadatos históricos de fixtures no tienen eliminación automática. OpenCode
administra su propio historial: los fragmentos que se envían por prompt pueden
quedar en ese historial y se procesan en el proveedor externo.

Los detectores reciben archivos y texto permitido en memoria. Son extensibles
y devuelven evidencia/categoría/confianza, no dependencias instaladas. Un
inventario sin detecciones no se convierte en una arquitectura conocida. La
huella solo representa los archivos efectivamente inventariados.

## Coordinación y Blackboard

Worker de Node.js independiente. PostgreSQL serializa reclamaciones, limita a
dos leases vigentes y rechaza trabajos activos duplicados por proyecto. Los
leases vencidos se recuperan hasta tres intentos totales. El inventario
determinista se repite al recuperar un proceso; no se reanuda una generación.
Los writes centrales comprueban el token y el estado, y la cancelación se
comprueba entre lecturas y etapas. En modo inteligente se solicita interrupción
al detectar cancelación o timeout; la confirmación efectiva del motor todavía
no se conserva de forma fiable.

El inventario local evita IA. El modo inteligente de fixtures requiere
habilitación del Worker; el adaptador utiliza una sesión por rol en
`sandbox/analyzer-runtime/`. Los roles tienen denegación de herramientas en la
configuración del motor. Nunca se proporciona la ruta del proyecto a esos
roles. Se transmiten como máximo 20 fragmentos de 1.000 caracteres por paquete.
El verificador obtiene hallazgos consultados desde PostgreSQL y su paquete de
evidencia; sin verificación suficiente se omiten las propuestas. La
implementación permite una corrección en este flujo, por debajo del tope de
dos, y el esquema limita solicitudes e intentos. Los errores estructurados
401/429 pausan el motor por máquina. Recuperar es una acción explícita local.

El historial conserva cada versión, etapas, eventos, evidencia, propuestas y
confirmaciones. La clasificación declarada del proyecto no cambia al confirmar
un resultado. La interfaz usa sondeo autenticado; OWNER solicita, revoca,
encola, cancela y confirma. MEMBER puede leer proyectos e informes autorizados.
