# Arquitectura de Fase 01 — Fundación

## 1. Alcance

La Fase 01 añade una superficie web privada y persistencia relacional a la POC
de Fase 00/00.1. Conserva el dominio y el adaptador OpenCode ya validados. No
implementa entidades de negocio, colas, Worker ni orquestación productiva.

## 2. Componentes

```text
Navegador
   │ HTTP localhost:3001
   ▼
apps/web (Next.js App Router, React, Better Auth)
   ├── packages/database (Prisma + adapter-pg)
   │       ├── PostgreSQL dev  127.0.0.1:55432, volumen
   │       └── PostgreSQL test 127.0.0.1:55433, tmpfs
   └── packages/opencode-adapter/diagnostic
           └── servicio OpenCode oficial en HTTP loopback
```

- `apps/web`: UI, sesiones, rutas privadas y API de diagnóstico.
- `packages/database`: esquema, cliente, migraciones y protecciones de entorno.
- `packages/opencode-adapter`: mantiene el motor de Fase 00 y añade diagnóstico
  de solo lectura.
- `docker-compose.yml`: únicamente PostgreSQL; Next.js y OpenCode siguen en
  Windows.

## 3. Decisiones de versiones

Todas las versiones son exactas. Se eligieron Next.js 16.4.6, React 19.3.1,
Tailwind CSS 4.3.5, Better Auth 1.7.29, Prisma 7.10.1, Zod 4.6.7 y PostgreSQL 18.
Prisma 8 era release candidate y el adaptador de Better Auth no lo soportaba.
Prisma 7 usa el generador `prisma-client`, salida explícita y `@prisma/adapter-pg`.

## 4. Datos

La migración `20261202130000_auth_foundation` crea únicamente el esquema mínimo
de Better Auth:

- `user`;
- `session`;
- `account`;
- `verification`;
- `rateLimit`.

No existen modelos de empresa, proyecto, agente o ejecución de producto. El
cliente generado se excluye de Git y se reproduce con `npm run db:generate`.

La URL de pruebas debe:

1. usar PostgreSQL;
2. apuntar a una base cuyo nombre termine en `_test`;
3. no coincidir con desarrollo.

Estas reglas se comprueban antes de migrar o abrir el cliente de integración.

## 5. Autenticación

Better Auth usa correo y contraseña, Prisma y sesiones persistentes. El registro
público se deshabilita mediante `emailAndPassword.disableSignUp`. La API pública
devuelve `EMAIL_PASSWORD_SIGN_UP_DISABLED`.

El seed:

- recibe nombre, correo y contraseña exclusivamente por entorno;
- no imprime la contraseña;
- crea la cuenta mediante la API de Better Auth para conservar su hashing;
- marca el correo inicial como verificado;
- no cambia nada si el mismo correo ya existe;
- se detiene si existe cualquier otro usuario.

Las rutas `/dashboard`, `/settings` y el diagnóstico exigen una sesión en el
servidor. Las cookies son `HttpOnly`, `SameSite=Lax` y `Secure` en producción.
La sesión dura siete días y el rate limiting usa PostgreSQL.

## 6. Diagnóstico OpenCode

`GET /api/diagnostics/opencode` requiere sesión y devuelve:

- `CONNECTED`;
- `DISCONNECTED`;
- `NOT_CONFIGURED`;
- `ERROR`.

La operación usa descubrimiento oficial, acepta solo `http:` sobre loopback,
rechaza credenciales embebidas y redirecciones, tiene timeout de dos segundos y
sanitiza errores. Solo consulta `server.info`; no inicia el servicio, no crea
sesiones y no consume modelos.

La autenticación de la aplicación es independiente de OpenCode. La selección de
cuenta OpenCode continúa siendo manual mediante `/connect`; no se leen tokens,
planes ni cuotas.

## 7. Interfaz

- `/login`: acceso privado, sin enlace de alta.
- `/dashboard`: estado de la fundación y límites de alcance.
- `/settings`: identidad local, tema claro/oscuro y diagnóstico OpenCode.

Los componentes base siguen el patrón shadcn/ui con Tailwind CSS y Radix Slot.
El tema usa `next-themes`.

## 8. Límites de seguridad

- Todos los puertos se enlazan a `127.0.0.1`.
- Docker no contiene Next.js ni OpenCode.
- Los secretos viven en `.env`, ignorado por Git; `.env.example` no incluye
  valores utilizables.
- No se confía en cabeceras IP de proxies durante esta fase local.
- PostgreSQL de pruebas no persiste al recrear su contenedor.
- Los controles de aplicación no sustituyen permisos ni aislamiento del SO.

## 9. Operación

Orden reproducible:

1. `npm install`;
2. configurar `.env`;
3. `docker compose up -d --wait`;
4. `npm run db:generate`;
5. `npm run db:migrate`;
6. `npm run db:migrate:test`;
7. `npm run db:seed`;
8. `npm run build`;
9. `npm run test:http`.

La aplicación escucha en `http://127.0.0.1:3001`.
