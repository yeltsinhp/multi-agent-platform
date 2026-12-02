# Multi-Agent Platform — Fase 00

Prueba de concepto local para validar OpenCode V2, sesiones multiproyecto,
agentes temporales, concurrencia controlada, Blackboard y recuperación de estado.
No contiene funcionalidades de producto de fases posteriores.

## Requisitos

- Windows PowerShell 5.1 o superior.
- Node.js 24 o superior y npm.
- Git.
- OpenCode 2.4.3 con un proveedor conectado manualmente.
- `pnpm` es opcional en esta fase.

## Instalación

```powershell
npm install
```

No se requieren API keys en `.env`; la autenticación se delega al servicio local
de OpenCode.

## Comandos

```powershell
npm run typecheck
npm test
npm run test:integration
npm run probe:opencode   # prueba real, consume una cantidad mínima del modelo
npm run probe:parallel   # dos sesiones reales como máximo
npm run probe:cancel     # interrupción real y eventos
npm run probe:blackboard # flujo local determinista, sin modelo
```

Los probes usan exclusivamente el servicio oficial descubierto en localhost,
timeouts y permisos de solo lectura.

## Limitaciones

- La Fase 00 es una POC, no un orquestador de producción.
- La ubicación de sesión no ofrece aislamiento de seguridad por sí sola.
- Las cuotas de ChatGPT pueden no estar disponibles mediante la API.
- El SDK embebido 2.4.3 fue evaluado y retirado: no encontró el modelo conectado
  del servicio compartido y sus dependencias exigían una versión superior de Node.
  La POC usa `@opencode/client` 2.4.3.
- La selección de cuenta es global a la integración activa del servicio, no una
  identidad de agente; no se cambia automáticamente.
- Las pruebas reales se ejecutan solo de forma explícita.
