# Fase 06.2 — Blackboard multiproyecto

## Turno, participante y evidencia

El flujo de revisión existente recibe un plan con participante responsable,
verificador, presupuesto y referencias de evidencia fijadas por digest.
El proyecto del turno se obtiene de `CollaborationParticipant` y su
asignación; su `TeamManifest`, versión y skills fijadas se conservan.
El Worker registra el modelo resuelto y el contexto. No selecciona agentes
ni activa skills por pertenecer a un plan. Los permisos efectivos siguen
vacíos y el proceso solo usa fixtures en `_test`.

`CollaborationEvidenceShare` contiene tarea, proyecto de origen, evidencia,
digest, destinatario, autorizador y revocación. Solo OWNER puede crearla
o retirarla. La pertenencia a tarea o ecosistema no concede autorización
de transmisión. Para evidencia propia y compartida, el Worker verifica
el informe actual, la fila de evidencia, ubicación de fixture y grant local
de IA. En acceso cruzado comprueba además la autorización exacta.

`ContextBuilder` conserva 12 mensajes, 1.200 caracteres por mensaje y
12.000 totales. La autorización de referencias es independiente de la
audiencia `SHARED`/`DIRECTED`/`OWNER`; el Builder exige ambas. Un mensaje
crítico fuera de alcance o demasiado largo bloquea el turno. El flujo
requiere referencias explícitas en lugar de adjuntar todos los informes.
Puede consumir evidencia persistida de Proyectos y sus extractos
sintéticos. Un plan autorizado puede fijar también un informe de ecosistema
o impacto por digest. La proyección conserva solo relaciones confirmadas
y caminos respaldados por las referencias autorizadas de sus proyectos;
excluye nodos ajenos y endpoints externos. Si no queda evidencia suficiente,
se bloquea el turno. Una asociación no sustituye esos permisos.

La comprobación se repite antes de reservar y publicar, bajo el candado
de tarea (que serializa el retiro de una autorización compartida) y los
candados de las filas que otorgan acceso. Se verifica identidad, vigencia
y lease; un retiro no elimina publicaciones aceptadas. Se conserva el
procedimiento de interrupción de sesión propia. No puede retirar datos
que ya llegaron al proveedor.

## Conflictos y decisiones

Los candidatos se agrupan por clave exclusiva dentro de un tablero. El
conjunto inicial conserva el par original; cada ampliación registra
aristas de incompatibilidad, una revisión monotónica y la propuesta
desplazada. Una diferencia puede quedar como alternativa sin añadir
una arista. Se conserva el puntero único de decisión efectiva; las
publicaciones y propuestas no se sobrescriben.

La evaluación identifica el conjunto exacto y su revisión. Puede recomendar
una opción, rechazar todas, combinar con una opción explícita, hacer una
recomendación parcial o solicitar información. La decisión efectiva cambia
solo con autorización OWNER en una transacción y una recomendación válida.
Un candidato añadido invalida la propuesta de la revisión anterior. Se
mantiene abierta una resolución parcial y se bloquea una evaluación
sin evidencia suficiente. La clave separa conflictos independientes.

## Lectura y disponibilidad

`nativeTurn` y `readHistoricalTurns` proporcionan un contrato legible por
tablero con `source` y `schemaVersion`. Los históricos usan un ID derivado
de ejecución y posición de checkpoint; la sesión y resultado se atribuyen
solo si coinciden con la publicación y la versión fijada. Campos
desconocidos se devuelven como `null`. El formato original sigue intacto.
El runner de Fase 06 conserva su adaptador de compatibilidad: valida
el prefijo aceptado y bloquea si el historial no coincide. No se reconstruye
una generación del proveedor ni se rellenan sesiones faltantes.

`turnReadiness` comprueba estado y dependencia; `hasDecisionDependencyBlock`
consulta la clave relevante. La disponibilidad declarativa no sustituye
el chequeo de autorización, evidencia, lease o presupuesto del Worker.
`getTask` ofrece las lecturas autorizadas de proyectos, participantes,
decisiones, conflictos, revisiones, ejecuciones y turnos. Estas interfaces
no planifican ni despachan nuevos trabajos.

La [validación de Fase 06.3](../reports/phase-06-3-report.md) acredita la
reclamación de un lease vencido y la reanudación de un checkpoint legado
válido. `acceptProposalTurn` es la frontera interna del Worker para aceptar
un resultado de propuesta vinculado al turno, participante y lease.
La transacción registra autoría, secuencia, resultado y revisión del
conflicto; OWNER conserva la autorización de la decisión efectiva.

El bloqueo de repositorios reales se mantiene (TOCTOU, reparse points,
EPERM y aislamiento incompleto del SO). Véase [informe y evidencias](../reports/phase-06-2-report.md).
