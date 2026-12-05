# Fase 03.1 — Seguridad y recuperación

## Lector Windows y consentimiento

El registro acepta rutas Windows, pero no otorga acceso. La CLI valida la
solicitud del OWNER y la identidad de máquina y directorio. El grant separa
lectura/inventario y `TRANSMIT_SANITIZED_EVIDENCE`. El Worker sigue limitándose
a fixtures sintéticos; OpenCode solo usa `sandbox/analyzer-runtime/`.

El lector aplica las reglas Windows de registro también al verificar la raíz
y a candidatos, comprueba ancestros, contención y `realpath`, y contrasta
identidad y tiempos del descriptor (bigint para dispositivo e inode). Revisa
autorización después de abrir y antes de consumir el descriptor. Los nombres
de exclusiones quedan en memoria; los checkpoints del Worker conservan
metadatos y referencias, no fragmentos. No hay archivos temporales de código
ni volcado de prompts. OpenCode puede conservar su propio historial de
fixtures. Los resultados persistidos se someten a una heurística adicional de
secretos, sin prometer detección exhaustiva.

`lstat`, canonicalización y `FileHandle.stat` son comprobaciones puntuales;
Node no encadena aperturas relativas a handles de directorio en este diseño.
Todavía hay ventanas entre consulta, apertura, lectura y revocación. Tampoco
se cubren todos los reparse tags, filtros ni unidades mapeadas. Para una
transición productiva, se requiere un lector aislado con identidad de mínima
autoridad, ACL verificadas y operaciones nativas sensibles a reparse points,
más pruebas que cubran sustitución concurrente. No se cambiaron ACL ni se
instalaron servicios. Referencias: [Node 24](https://nodejs.org/docs/latest-v24.x/api/fs.html),
[Reparse points](https://learn.microsoft.com/en-us/windows/win32/fileio/reparse-points),
[CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew).

## Recuperación y consistencia

La [resolución de modelos 03.3](phase-03-3-model-resolution.md) incluye el
modelo resuelto en la compatibilidad de las etapas de IA al recuperar.

El checkpoint de inventario conserva huella, autorización, informe, sellos de
archivos y directorios y un índice de evidencias. Al recuperar, se comprueban
los sellos; se regenera si no corresponden o si el escaneo fue truncado. Solo
el modo inteligente vuelve a abrir los fragmentos acotados, comprueba su
digest y ejecuta el filtro. La vigencia por sello es una comprobación de
metadatos para fixtures cooperativos, no una prueba de no modificación hostil.

Cada respuesta válida de modelo se guarda con sesión, fecha inicial/final y
hash de entrada (versión de contrato, huella, grant y prompt). Una recuperación
reutiliza respuestas compatibles y crea sesiones solo al necesitar un prompt.
Un paso interrumpido antes de persistir su respuesta puede repetirse dentro
del presupuesto total de cinco solicitudes; no se reanuda el texto interno.
Los checkpoints no se publican por HTTP. El Worker verifica lease, estado,
membresía y grant; PostgreSQL mantiene el límite de leases y unicidad por
proyecto. No hay PostgreSQL RLS.

## Cancelación y proveedor

El servicio de cancelación conserva la primera solicitud. El Worker identifica
su sesión activa en PostgreSQL, solicita interrupción y comprueba inactividad
con un plazo acotado. Si no se puede comprobar, conserva la sesión y registra
`BLOCKED/INTERRUPTION_UNCONFIRMED`. El Worker puede reclamar el caso para
reconciliarlo dentro del límite de intentos. La comprobación de inactividad
distingue que la sesión ya no estaba activa de una interrupción solicitada.
No se detiene OpenCode ni se cancelan sesiones ajenas.

Se distinguen `401`, `429` genérico y `provider.free-limit` cuando viene
estructurado. El servidor no deduce información de plan o cuota y no rota
cuentas. El plazo `retryAfterMs` del motor se conserva para bloquear una
reanudación manual prematura. No se envían solicitudes adicionales por
reintento automático ante un bloqueo del proveedor.
Después de levantar la pausa local, el OWNER solicitante puede reencolar el
mismo análisis bloqueado con su presupuesto restante; el Worker valida y
reutiliza el checkpoint aplicable.
