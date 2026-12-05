# Fase 01 — Fundación

## A. Resumen ejecutivo

Se implementó una fundación web privada sobre la POC validada de Fase 00/00.1:
Next.js App Router, React, Tailwind, componentes estilo shadcn/ui, PostgreSQL
dev/test en Docker, Prisma 7, Better Auth, dashboard, ajustes y diagnóstico
OpenCode protegido. El alcance termina antes de cualquier funcionalidad de Fase
02. Estado: **COMPLETADO**.

## B. Alcance entregado

- npm Workspaces conserva `packages/core` y `packages/opencode-adapter`.
- `apps/web` ejecuta Next.js en `127.0.0.1:3001`.
- `packages/database` contiene esquema, migración, cliente y guardas dev/test.
- PostgreSQL desarrollo y pruebas usan contenedores, credenciales y puertos
  distintos.
- Better Auth mantiene sesiones en PostgreSQL y bloquea altas públicas.
- El seed inicial es seguro, idempotente y no contiene credenciales.
- Dashboard y ajustes son privados.
- El diagnóstico OpenCode es autenticado, local, limitado y no usa modelos.
- Tema claro/oscuro y UI responsiva disponibles.

No se implementaron CRUD, Worker, React Flow, Pixel Office, OAuth, MFA,
orquestación de producción ni Fase 02.

## C. Entorno validado

| Componente | Versión/estado |
|---|---|
| Node.js | 24.14.0 |
| npm | 11.9.0 |
| TypeScript | 5.9.3 |
| Next.js | 16.4.6 |
| React | 19.3.1 |
| Tailwind CSS | 4.3.5 |
| Better Auth | 1.7.29 |
| Prisma | 7.10.1 |
| PostgreSQL | 18-alpine, dos servicios saludables |
| `@opencode/client` | 2.4.3 |
| Vitest | 4.1.12 |

Los puertos `55432`, `55433` y `3001` estaban disponibles al configurar esta
fase. No se modificaron contenedores ajenos.

## D. Persistencia y migraciones

La migración inicial crea las cinco tablas requeridas por Better Auth. Se aplicó
con éxito tanto a `multi_agent_platform` como a
`multi_agent_platform_test`. Desarrollo usa el volumen
`map-postgres-dev-data`; pruebas usa `tmpfs`.

`db:check:test` confirmó el sufijo `_test` y la separación. La integración abrió
el cliente Prisma contra la base de pruebas y consultó las cinco tablas.

## E. Autenticación y seed

El registro público está deshabilitado en la configuración usada por la web. La
prueba HTTP obtuvo `400` y el código estable
`EMAIL_PASSWORD_SIGN_UP_DISABLED`, que es el contrato de Better Auth 1.7.29.

El usuario inicial se creó mediante una instancia de autenticación habilitada
solo dentro del proceso de seed. Una segunda ejecución informó que el usuario ya
existía y no hizo cambios. No se imprimieron ni persistieron credenciales en
archivos versionados.

Las páginas privadas redirigen a `/login`; login real, dashboard, ajustes y API
de diagnóstico fueron comprobados con la cookie de sesión emitida por Better
Auth.

## F. Diagnóstico OpenCode

El diagnóstico:

- descubre, pero no inicia, el servicio;
- valida HTTP y hosts loopback;
- rechaza redirecciones y credenciales en URL;
- usa timeout de dos segundos;
- devuelve estados explícitos y mensajes sanitizados;
- exige sesión y `Cache-Control: no-store`;
- no crea prompts ni sesiones.

Se añadieron seis pruebas unitarias con dependencias simuladas y una prueba HTTP
protegida. No se repitieron probes de modelo porque motor, concurrencia,
Blackboard, cancelación, recuperación y delegación no cambiaron.

## G. Pruebas ejecutadas

| Comando | Resultado |
|---|---|
| `docker compose config --quiet` | aprobado |
| `docker compose up -d --wait` | 2/2 servicios saludables |
| `npm run db:generate` | cliente Prisma generado |
| `npm run db:migrate` | 1/1 migración aplicada |
| `npm run db:migrate:test` | 1/1 migración aplicada |
| `npm run db:check:test` | base de pruebas validada |
| `npm run db:seed` | usuario creado |
| `npm run db:seed` (repetición) | idempotente, sin cambios |
| `npm run typecheck` | aprobado, 0 errores |
| `npm run lint` | aprobado, 0 errores |
| `npm test` | 50/50 |
| `npm run test:integration` | 3/3 |
| `npm run build` | aprobado, 7 rutas |
| `npm run test:http` | 4/4 |
| `git diff --check` | aprobado, sin errores de whitespace |

Las pruebas unitarias y de integración no consumen modelos. `test:http` usa el
build local, PostgreSQL local y el servicio OpenCode únicamente para
`server.info` cuando está disponible.

## H. Auditoría

`npm audit` informa tres entradas altas que representan una misma cadena:

```text
prisma@7.10.1
└─ @prisma/config@7.10.1
   └─ effect@3.20.0 (GHSA-7589-6fvf-x4pw)
```

Prisma fija esa versión exacta. npm solo propone bajar a Prisma 6.12.0; no existe
un parche compatible publicado para Prisma 7. Forzar `effect` fuera del rango
declarado se descartó porque produciría una instalación no soportada. El paquete
afectado pertenece a configuración/CLI de Prisma y procesa archivos controlados
del repositorio, no entradas HTTP. Se mantiene como limitación conocida hasta
una versión estable compatible.

El aviso bajo de `esbuild` detectado inicialmente se eliminó fijando `0.28.2`
mediante `overrides`. No hay avisos críticos.

## I. Archivos principales

- `apps/web/app`: rutas, layout privado y APIs.
- `apps/web/components`: login, navegación, tema, diagnóstico y UI base.
- `apps/web/lib`: entorno, Better Auth, sesión y utilidades.
- `apps/web/scripts/seed-admin.ts`: alta inicial.
- `packages/database`: Prisma, migración y guardas.
- `packages/opencode-adapter/src/diagnostic.ts`: consulta local sanitizada.
- `docker-compose.yml`: PostgreSQL dev/test.
- `scripts/run-http-tests.ts`: servidor efímero y pruebas HTTP.
- `docs/architecture/phase-01-foundation.md`: arquitectura reproducible.

## J. Limitaciones y siguiente frontera

- La cuenta inicial es la única vía de alta en esta fase.
- No hay recuperación de contraseña, correo saliente, OAuth ni MFA.
- No existe aislamiento de SO para procesos OpenCode.
- La base de desarrollo es local y no representa una topología productiva.
- El diagnóstico no gestiona la conexión ni la cuenta OpenCode.
- Fase 02 requiere autorización expresa y no fue iniciada.
