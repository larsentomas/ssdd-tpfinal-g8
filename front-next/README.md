# Huella: frontend de seguimiento de mascotas (Grupo 8, variante `notifications`)

Frontend en Next.js 15 + TypeScript para el TP Final de Sistemas Distribuidos. Consume el backend REST del grupo
(contrato común v1, 14 rutas) y la plataforma Ovenbird IoT Cloud mediante `@ovenbird/react`.

## Qué hace

**Base común**
- Registro, login y sesión con JWT Bearer. Las rutas internas están protegidas.
- CRUD de mascotas con paginación.
- Código de emparejamiento (`POST /pairing-codes`) con instrucciones para la app móvil Ovenbird Smart.
- Vinculación y desvinculación de collares.
- Mapa en vivo con estado en línea y batería.
- Errores RFC 9457 (`application/problem+json`) mostrados con detalle y reintento.

**Variante `notifications` (Grupo 8)**
- Preferencias: zona horaria IANA y horario de silencio, que puede cruzar la medianoche. Durante el silencio los avisos se guardan en el feed y al terminar llega un único resumen.
- Reglas por mascota: `low_battery` (umbral 1–95 %), `offline` (demora 0–600 s) y `back_online`, cada una con activación, push y cooldown.
- Feed paginado con filtros por mascota, tipo y no leídas, marcar como leída, contador en el menú y polling (feed 20 s, contador 30 s, pausado con la pestaña oculta).
- Web Push: Service Worker (`public/sw.js`) y suscripción desde Preferencias.

**Compatibilidad entre grupos.** Tras autenticar se consulta `GET /capabilities` (pública). La UI de notificaciones
(menú, rutas, contador, reglas en el detalle de mascota y todas sus llamadas) solo existe si `"notifications"` está en
`variants`. Si falta, el endpoint da 404 o hay un error de red, la app opera en modo base sin mostrar errores.

## Ejecución

Requisitos: Node 20 o superior.

```powershell
cd front-next
npm install
copy .env.example .env.local   # completar las variables
npm run dev                    # http://localhost:3000
```

El repositorio incluye un `.npmrc` con `legacy-peer-deps=true`: `@ovenbird/react@1.0.0` declara como peer
`react ^18`, pero Next 15 requiere React 19. Sin ese archivo, `npm install` y `npm ci` fallan con `ERESOLVE`.
No hace falta pasar flags a mano.

Build de producción: `npm run build` y `npm start`. Verificación de tipos: `npm run typecheck`.

## Variables de entorno

Solo variables públicas, definidas en `.env.local` (ver `.env.example`).

| Variable | Uso |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Base REST del backend, incluido `/api/v1`. Es lo único que se cambia para probar contra el backend de otro grupo. Si falta, se usa `http://localhost:3001/api/v1`. |
| `NEXT_PUBLIC_OVENBIRD_URL` | URL de la plataforma Ovenbird, usada solo por `@ovenbird/react`. Sin ella el mapa muestra un aviso. |

`OVENBIRD_CLIENT_SECRET` **nunca** se define en el frontend: vive solo en el backend. El navegador recibe únicamente un
token de corta duración desde `POST /embed-token`.

## Decisiones de diseño

- **Arquitectura.** `src/lib/api` (cliente HTTP, endpoints, errores), `src/providers` (autenticación y capacidades),
  `src/features/*` (mascotas, collares, mapa, notificaciones), `src/components` (estados, paginación).
- **Cliente HTTP.** Un único `api()` agrega el Bearer, normaliza cualquier error a `ApiError` (RFC 9457, con respaldo si
  el servidor no envía `problem+json`) y ante un 401 cierra la sesión.
- **Ovenbird.** Toda comunicación con la plataforma pasa por `@ovenbird/react` (`OvenbirdProvider`, `DeviceMap`,
  `useDeviceStatus`, `OnlineBadge`, `BatteryIndicator`). `getToken` llama al backend y es estable con `useCallback`. La batería
  se lee del DP `battery_pct`.
- **Hallmark.** Es una pantalla de aplicación (`--scope app`): colores y tipografías solo por tokens, tablas antes que
  tarjetas, cuatro estados por región (carga, vacío, error, datos), paginación y filtros en la URL, confirmación en los
  borrados y movimiento solo para estados. Identidad "Huella": papel cálido, verde bosque y un ámbar como único
  acento de alerta, con Fraunces para títulos e Instrument Sans para la interfaz. Se valida con
  `node ../.agents/skills/hallmark/scripts/sloplint.mjs src/app/globals.css --scope app`.
- **Responsive.** En celular hay barra de navegación inferior, tablas apiladas y el mapa arriba de la lista. En escritorio
  hay barra superior y dos columnas en el mapa.

## Cómo probarlo

1. Levantar el backend (`back-nest`) y revisar que `GET <API_URL>/capabilities` incluya `"notifications"`.
2. Registrar un usuario, crear una mascota y generar un código de emparejamiento en **Collares**.
3. Completar el alta del collar desde la app Ovenbird Smart o con el simulador, y vincularlo a la mascota.
4. Abrir **Mapa** y comprobar posición, estado en línea y batería.
5. Para generar avisos, bajar la batería del collar o dejar de enviar telemetría, y revisar **Alertas**.

**Web Push.** Requiere HTTPS o `localhost` y `VAPID_PUBLIC_KEY` en el backend. Verificar en Preferencias: el estado
cambia a "Activadas", en DevTools > Application > Service Workers aparece `sw.js`, llega una notificación del sistema con
la pestaña cerrada y al hacer clic se abre `/notifications`. Si el navegador bloquea el permiso, la UI lo indica.
