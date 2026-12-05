# Fase 04 — Universal Ecosystem Analyzer

## Límites y componentes

El ecosistema es una agrupación de proyectos registrados y sistemas externos
del mismo Workspace. Puede estar vacío, ser cíclico, estar desconectado o
contener cualquier combinación de tecnologías. La clasificación de dependencias
y su alcance son cadenas acotadas, extensibles y no implican uso en producción.

- `apps/web`: autenticación Better Auth, validación Zod, autorización de
  Workspace y rol, gestión, grafo y encolado.
- `packages/ecosystem-analyzer`: contratos de datos y algoritmos puros, sin
  OpenCode, Prisma ni dependencias de red.
- `packages/database`: modelos, restricciones, selección tenant-scoped de
  informes y creación de snapshots desde informes persistidos.
- `packages/project-analyzer`: adaptador estático opcional de
  `integration-contracts.json` para capturar observaciones estructuradas en el
  informe existente. Se ejecuta dentro del lector autorizado de Fase 03.
- `apps/worker`: la misma cola PostgreSQL y el mismo proceso ejecutan
  Project Analysis, Ecosystem Analysis e Impact Analysis.

## Persistencia y dirección

```text
Workspace 1──* Ecosystem 1──* EcosystemNode
Workspace 1──* Project 1──* EcosystemNode(PROJECT)
Workspace 1──* ExternalSystem 1──* EcosystemNode(EXTERNAL)
EcosystemNode(consumer) → EcosystemNode(provider)
                      EcosystemDependency 1──* EcosystemDependencyRevision
Ecosystem 1──* EcosystemAnalysis 0..1──* EcosystemDependency detectada
```

`A → B` significa **A consume o depende de B**. Una asociación es un nodo de
proyecto, sin copiar el registro del proyecto. La FK compuesta asegura el
Workspace de proyecto/sistema y la FK de ambas puntas asegura el ecosistema.
La exclusión proyecto/sistema se valida también mediante un `CHECK`. Las
relaciones son únicas por par dirigido y tipo. El informe puede conservar más
contratos candidatos del mismo tipo y par; la arista actual conserva uno.

Los sistemas externos tienen categoría libre y origen HTTP(S) opcional. Solo
se conserva el origen normalizado, sin usuario, contraseña, ruta, parámetros
ni fragmento. No se usa como enlace ni se consulta. Al archivar un ecosistema
se conservan sus nodos, proyectos, dependencias y análisis. Al retirar un
proyecto se conserva su nodo lógico; se marcan obsoletas sus aristas y se
ocultan del grafo activo. Reincorporarlo no reactiva silenciosamente esas aristas.
Archivar un proyecto conserva el nodo con etiqueta de archivado y excluye sus
aristas del impacto. Archivar un externo o cambiar su origen deja obsoletas las
relaciones incidentes. Los cambios se mantienen en revisiones.

`source=DECLARED|DETECTED`, `review=PENDING|CONFIRMED|REJECTED` y vigencia se
representan por separado. Confirmar y rechazar son acciones del OWNER con
actor, fecha y versión. Reanalizar no sobrescribe aristas existentes.

## Informes, evidencias y contratos

Se selecciona el último informe terminal utilizable por proyecto y Workspace,
con su versión y huella. Un proyecto sin informe puede tener relaciones
declaradas y da lugar a análisis parciales. No se encolan nuevos inventarios
automáticamente. El snapshot conserva clasificación, tecnologías, estructura,
hallazgos aprobados, identificadores de recomendaciones e índice de evidencia.
Una nueva versión o un cambio relevante deja los resultados anteriores como
potencialmente obsoletos, sin alterarlos.

Cada observación de integración enlaza un archivo del informe, con ID, hash,
tipo, alcance y limitación estática. Los contratos representan protocolo,
operación, ruta, solicitud, respuesta y versión opcionales. El adaptador
compara consumo con provisión por identidad, protocolo, operación y ruta.
Las referencias ambiguas se excluyen; los campos conocidos incompatibles quedan
en el informe de análisis. Un externo puede respaldarse por coincidencia con
la referencia explícita del consumidor y el origen declarado. La compatibilidad
del sistema externo sigue desconocida. Ningún contrato estático se presenta
como probado por tráfico real. Los informes antiguos que no tienen
observaciones estructuradas siguen disponibles como contexto, con esa limitación.

## Grafo e impacto

El motor puro usa listas de adyacencia en ambos sentidos, componentes débiles
y componentes fuertemente conexas (Kosaraju). El orden topológico respeta el
sentido consumidor → proveedor y solo se retorna si no hay ciclos. Estos
cálculos son `O(V + E)`. Una BFS inversa por objetivo obtiene distancias y un
camino mínimo por consumidor; se enumeran caminos simples adicionales con
límites de 200 nodos, 1.000 aristas, 16 saltos, 100 caminos y ocho objetivos.
El coste de caminos está acotado por el presupuesto y candidatos recorridos;
el límite de caminos no impide obtener distancias. Si se alcanza el límite de
profundidad, el informe marca el resultado truncado. «Sin relación identificada»
no prueba ausencia de impacto.

El alcance confirmado usa relaciones aceptadas y vigentes. El ampliado
agrega declaraciones y detecciones vigentes, y ambos excluyen las rechazadas
y obsoletas. El cambio de B examina consumidores de B (recorrido inverso),
sin invertir el sentido de las aristas persistidas. El análisis guarda
distancias, caminos, ciclos, relaciones inciertas y contratos del alcance.
Impact Analyst agrega categorías de inspección, posible modificación,
validación, pruebas, impacto desconocido o sin impacto identificado.

## Worker y Blackboard

La reclamación mantiene el candado transaccional compartido `30303`.
Cuenta leases vigentes de Project y Ecosystem (incluido Impact) y reservas por
sesiones activas pendientes de reconciliar. Máximo dos plazas entre Workers.
Cada lease incluye propietario, token, fecha de vigencia, renovación y hasta
tres intentos de recuperación. Los trabajos equivalentes se deduplican por
hash canónico de solicitud y snapshot; un índice parcial protege los activos.

El Blackboard del ecosistema reside en la fila de análisis: snapshot de
entrada, checkpoints por rol, eventos de procedencia, resultado, estado y
contador de solicitudes reservadas. Verifier recibe propuestas leídas del
checkpoint ya persistido. Las sesiones de Analyst, Verifier e Impact son
independientes, con herramientas denegadas en `sandbox/analyzer-runtime/`.
No tienen acceso a PostgreSQL ni a los proyectos. Un veredicto no crea una
confirmación humana. Las correcciones quedan como observación en el informe;
no hay diálogo automático de corrección. La recuperación reutiliza etapas con
hash de entrada y modelo compatible. El presupuesto por análisis no reinicia.

El Worker comprueba lease, cancelación, autorización, vigencia de los informes
y revisión del grafo antes de enviar o publicar. El commit final es
transaccional con el candado de fila del ecosistema. Se descartan resultados
tardíos. Se reutiliza la interrupción comprobada de sesiones de 03.3; si falla,
se conserva la sesión para reconciliación y el estado es bloqueado.

Se reutiliza ModelResolver y el modelo explícito/default validado en la
ubicación del Worker. Se conserva el modelo solicitado, resuelto y efectivo
observable y el ID de sesión. Un `401` o `429` pausa la máquina y se conserva
Retry-After. La reanudación es explícita y respeta el presupuesto y la revisión
original; no se modifica la conexión OpenCode ni la selección de cuenta.

## Interfaz, permisos y seguridad

`/dashboard/ecosystems`, `/new`, `/:id` y `/:id/analyses/:analysisId`.
El detalle agrupa proyectos, sistemas, dependencias, revisión, grafo, análisis e
impacto como secciones. React Flow 13 usa flechas, texto y estilos de línea,
pan, zoom, ajuste, minimapa y selección. Posiciones locales y efímeras.

Los endpoints `/api/ecosystems?workspaceId=…`, `/api/ecosystems/:id` y
`/api/ecosystems/:id/analyses/:analysisId` revalidan sesión y pertenencia.
Las mutaciones (`POST`) verifican origen local y OWNER, con payloads de
comandos discriminados y estrictos. La base aplica FKs compuestas e índices;
no usa PostgreSQL RLS. Los análisis inteligentes necesitan autorización local
vigente de informes sintéticos y consentimiento específico de cada trabajo.
Se envían IDs, observaciones acotadas y contratos; no se envían rutas absolutas,
código fuente ni URLs registradas. Los orígenes de servicios se sustituyen
por referencias opacas en el prompt. La descripción del cambio es opcional
y se envía únicamente en impacto inteligente con consentimiento.

No se habilitan repositorios reales, hooks o MCP de proyectos. Persisten los
límites Windows de TOCTOU, reparse points y falta de aislamiento de SO.
Los comandos de validación están en [el informe](../reports/phase-04-report.md).
