# FINZORA · educación financiera para jóvenes

Web educativa y gratuita sobre finanzas personales para gente joven en España: conceptos básicos, herramientas que funcionan sin registro y una cuenta opcional para guardar tus ingresos y gastos.

> **Aviso:** Esta web ofrece información educativa y general sobre finanzas personales. No constituye asesoramiento financiero, jurídico, fiscal ni de inversión. No recomendamos comprar, vender o contratar ningún producto financiero. Las decisiones económicas corresponden exclusivamente al usuario. Si necesitas asesoramiento personalizado, consulta con un profesional autorizado.

Producción: https://finzora.up.railway.app

## Funciones

**Sin cuenta (los datos se quedan en el navegador):**

- Conceptos: presupuesto, ahorro, gastos, deuda, inversión y fondo de emergencia.
- Registro de ingresos y gastos en `localStorage`, con exportación a CSV.
- Calculadora de presupuesto por porcentajes y meses de fondo de emergencia.
- Recursos gratuitos de fuentes oficiales, contacto (abre tu correo, no envía nada) y textos legales.

**Con cuenta (opcional, PostgreSQL):**

- Crear cuenta, iniciar y cerrar sesión, y recuperar la contraseña (si hay SMTP configurado).
- Panel mensual: ingresos, gastos y balance, gráfico por categoría y lista de movimientos.
- Añadir, editar y borrar movimientos con un formulario cómodo en el móvil.
- Exportar todos los datos en CSV o JSON.
- Eliminar la cuenta y todos sus datos al momento.

**Panel de administración** (`/panel-admin.html`):

- **Resumen:** usuarios registrados y activos, nuevos registros, movimientos guardados, uso de las herramientas (contadores agregados) y errores recientes, con gráficos no identificables.
- **Usuarios:** búsqueda, fecha de alta, estado y último acceso. Permite activar o desactivar cuentas, cambiar el rol (usuario o editor), exportar los datos de una cuenta y borrar sus movimientos o la cuenta entera escribiendo su email para confirmar. Nunca muestra contraseñas ni importes.
- **Contenido:** artículos, recursos y preguntas frecuentes con borradores, autor, fechas e historial. Lo publicado aparece en Recursos.
- **Privacidad:** solicitudes de exportación o eliminación (las envían los usuarios desde su panel o se registran a mano), su gestión y qué datos se conservan.
- **Sistema:** estado de la base de datos y del servidor, versión, migraciones, últimos errores técnicos, últimos accesos y auditoría.

**FINZORA Pro** (10 € al mes u 80 € al año, IVA incluido):

- Metas de ahorro guiadas: objetivo, fecha y aportaciones, con lo que conviene apartar cada mes.
- Informes de 6, 12 o 24 meses: evolución de ingresos y gastos, gasto por categoría y tasa de ahorro.
- Categorías propias.
- Cursos y guías exclusivos, publicados desde la administración marcando «Solo para FINZORA Pro».

**Cómo se cobra:**

- El pago se hace en la tienda de Shopify (`nexus-2027-store.myshopify.com`, con el nombre FINZORA), con la app gratuita Shopify Subscriptions. Hay dos productos: `FINZORA-PRO-MENSUAL` (plan cada mes) y `FINZORA-PRO-ANUAL` (plan cada año).
- Los botones de `pro.html` llevan directamente al pago con el plan elegido. Antes hay que marcar que se han leído las condiciones.
- Shopify avisa a `POST /api/shopify/webhook` cuando un pedido se paga, se cancela o se actualiza (reembolsos).
  - La web comprueba la firma HMAC con `SHOPIFY_WEBHOOK_SECRET` y descarta avisos repetidos.
  - Activa o retira Pro en la cuenta con el **mismo email** del pedido. Si la cuenta aún no existe, se aplica al crearla.
  - Las renovaciones se encadenan: cada periodo empieza donde termina el anterior.
- Desde la administración (sección Suscripciones) se ven las compras y se puede dar o retirar Pro a mano.
- La web nunca recibe datos de tarjeta.

Las condiciones de venta están en `condiciones.html`.

## Seguridad

- Contraseñas con **Argon2id** (nunca en texto plano).
- Sesión con un token aleatorio en una cookie `HttpOnly`, `Secure` y `SameSite=Lax`, llamada `__Host-fa_session` en producción. En la base de datos solo se guarda su hash SHA-256. Caduca a los 14 días.
- **CSRF:** token por sesión en la cabecera `X-CSRF-Token` y comprobación de `Origin` en toda petición que modifica datos.
- **Fuerza bruta:**
  - Inicio de sesión: 5 intentos por email y 30 por IP cada 15 min.
  - Registro: límite por IP.
  - Recuperación: límite por IP y por email.
  - Las claves se guardan como hash.
- Cada consulta filtra por `user_id`, así que un usuario no puede leer, editar ni borrar datos de otro. Está probado de forma automática.
- Validación de entrada:
  - Email.
  - Contraseña de 10 a 200 caracteres.
  - Concepto de 1 a 60 caracteres.
  - Importe positivo con 2 decimales.
  - Fecha válida.
  - Cuerpo de la petición: JSON de 16 KB como máximo.
- Los errores son genéricos y los logs no incluyen datos personales ni financieros.
- CSP estricta (solo recursos propios y ningún script en línea), además de `X-Frame-Options` y `Referrer-Policy`.
- Exportación CSV protegida contra inyección de fórmulas.
- Todas las consultas SQL son parametrizadas. `npm test` falla si alguna consulta se construye con texto de la petición.

### Seguridad del panel de administración

- **Protección en el servidor:** todo se comprueba en el servidor. La página no contiene datos; cada petición a `/api/admin/*` exige una sesión de administración válida y sin ella responde 401.
- **Usuario `Admin`:** su contraseña es la variable secreta `ADMIN_PASSWORD` de Railway.
  - Al arrancar se convierte en un hash Argon2id en memoria y se borra de las variables del proceso.
  - Si falta o es débil (menos de 12 caracteres o una contraseña típica), el acceso queda bloqueado y se muestra un error de configuración.
- **Editores:** usuarios con rol `editor` pueden entrar con su email y su contraseña, pero solo a la sección Contenido. Un usuario normal recibe el mismo mensaje que con datos incorrectos.
- **Sesiones:** cookie propia `__Host-fa_admin` (`HttpOnly`, `Secure`, `SameSite=Strict`). Caduca a las 8 horas o tras 30 minutos sin actividad y se puede cerrar.
- **CSRF y fuerza bruta:** token CSRF y comprobación de `Origin` en cada acción. Máximo 5 intentos fallidos por IP y 10 por usuario cada 15 minutos.
- **Confirmación:** borrar una cuenta o sus datos exige escribir el email exacto; borrar contenido pide confirmación.
- **Auditoría:** accesos, intentos fallidos y acciones quedan registrados sin contraseñas y con la IP cifrada con un hash.
- **Índices y caché:** el panel se sirve con `noindex` y sin caché.

## Estructura de la base de datos

La migración `migrations/001_init.sql` crea estas tablas:

| Tabla | Contenido |
|---|---|
| `users` | `id` (uuid), `email` (único, en minúsculas), `password_hash` (Argon2id), `created_at`, `updated_at` |
| `sessions` | `token_hash` (SHA-256), `user_id`, `csrf_token`, `created_at`, `last_seen_at`, `expires_at` |
| `categories` | 16 categorías globales de gasto e ingreso (`user_id` nulo; preparada para categorías propias) |
| `transactions` | `id` (uuid), `user_id`, `kind` (ingreso/gasto), `category_id`, `concept`, `amount_cents`, `occurred_on`, `created_at`, `updated_at` |
| `password_resets` | `token_hash`, `user_id`, `expires_at` (1 h), `used_at` |
| `auth_attempts` | `key_hash` y `created_at`, para limitar intentos (se borran a las 24 h) |
| `roles` | `usuario`, `editor` y `admin` (este último reservado a la cuenta Admin) |
| `admin_sessions` | sesiones de administración: hash del token, CSRF, quién y con qué rol, caducidad |
| `content_items` | artículos, recursos y preguntas frecuentes: tipo, título, resumen, texto, enlace, estado (borrador o publicado), autor y fechas |
| `privacy_requests` | solicitudes de exportación o eliminación: email, tipo, mensaje, estado, nota interna y quién la cerró |
| `audit_log` | quién, qué acción, sobre qué, detalles, hash de la IP y fecha (1 año) |
| `error_log` | ruta y código de cada error técnico (90 días) |
| `usage_daily` | contadores diarios agregados de uso (sin identificar a nadie) |
| `pro_purchases` | cada compra o concesión de Pro: email, plan, origen (Shopify o manual), pedido, importe, estado y periodo |
| `shopify_events` | avisos de Shopify ya procesados (evita duplicados) |
| `savings_goals` y `goal_deposits` | metas de ahorro y sus aportaciones o retiradas |
| `schema_migrations` | migraciones aplicadas |

Migraciones: `001_init.sql` (cuentas, sesiones, categorías y movimientos), `002_admin.sql` (roles; estado, rol y último acceso en `users`; administración, contenido, privacidad, auditoría, errores y uso) y `003_pro.sql` (compras Pro, avisos de Shopify, metas de ahorro y contenido solo Pro).

Borrar un usuario borra en cascada sus sesiones, movimientos y enlaces de recuperación. Las migraciones se aplican solas al arrancar (con bloqueo para que no se apliquen dos veces). También puedes aplicarlas con `npm run migrate`. Una limpieza horaria elimina sesiones caducadas, intentos antiguos y enlaces de recuperación usados.

## Ejecutar en local

Requisitos: Node 18 o superior y, si quieres probar las cuentas, PostgreSQL.

```bash
npm install
cp .env.example .env          # rellena DATABASE_URL con tu base de datos local
export $(grep -v '^#' .env | xargs)
npm start
# Abre http://localhost:3000
```

Sin `DATABASE_URL`, la web funciona igual pero las cuentas aparecen desactivadas.

```bash
npm test   # comprueba avisos, páginas, recursos locales y que no haya secretos
```

## Variables de entorno

Ninguna variable contiene valores en el código. Consulta `.env.example`.

| Variable | Obligatoria | Para qué |
|---|---|---|
| `DATABASE_URL` | Para las cuentas | Conexión a PostgreSQL. En Railway: `${{Postgres.DATABASE_URL}}` |
| `ADMIN_PASSWORD` | Para el panel | Contraseña del usuario `Admin`. Secreta: solo en Railway, nunca en el código. Mínimo 12 caracteres |
| `SHOPIFY_WEBHOOK_SECRET` | Para vender Pro | Secreto de firma de los webhooks de Shopify (Configuración → Notificaciones → Webhooks). Secreto: solo en Railway |
| `SHOPIFY_SHOP_DOMAIN`, `PRO_CHECKOUT_MONTHLY_URL`, `PRO_CHECKOUT_ANNUAL_URL`, `PRO_MANAGE_URL` | No | Solo si cambias de tienda o de productos. Por defecto apuntan a la tienda FINZORA actual |
| `PORT` | No | Railway la define automáticamente |
| `APP_URL` | Recomendable | URL pública para los enlaces de recuperación |
| `SMTP_URL` | No | Servidor de correo para recuperar contraseñas. Sin ella, no se envían correos |
| `MAIL_FROM` | No | Remitente de los correos |
| `PGSSLMODE` | No | `require` solo si conectas por una URL pública que exige TLS |
| `PG_POOL_MAX` | No | Conexiones máximas (por defecto, 5) |
| `CONTACT_EMAIL` | No | Email que se muestra en Contacto |

## Desplegar en Railway

1. **New Project → Deploy from GitHub repo** y elige este repositorio. Railway detecta Node y usa `npm start`. `railway.json` configura `/health` como comprobación de salud.
2. En el mismo proyecto, añade la base de datos con **+ Create → Database → PostgreSQL**.
3. En el servicio web, abre **Variables** y añade:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (es una referencia: Railway pone el valor, que no se copia en ningún sitio).
   - `APP_URL` = la URL pública del servicio.
   - `SHOPIFY_WEBHOOK_SECRET` = el «Secreto de firma» que muestra Shopify en Configuración → Notificaciones → Webhooks. Cópialo tú directamente; sin él, los pagos no activan Pro.
   - `ADMIN_PASSWORD` = una contraseña larga y única para el panel de administración. Escríbela tú directamente en Railway: no la pongas en GitHub, en el código ni en mensajes.
   - Si quieres recuperación por email, añade también `SMTP_URL` y `MAIL_FROM`.
4. En **Settings → Networking**, genera un dominio público.
5. Despliega. Al arrancar se aplican las migraciones y `/health` responde `ok` cuando la base de datos está conectada.

Si el despliegue automático no está activo (porque no está instalada la app de GitHub de Railway), usa **Ctrl+K → Deploy latest commit** después de cada cambio.

## Estructura

```
public/            web estática (HTML generado, CSS y JS sin dependencias externas)
  js/app.js        utilidades del cliente (API con CSRF, avisos, animación de cifras)
  js/auth.js       registro, inicio de sesión y recuperación
  js/panel.js      panel de la cuenta
  js/admin.js      panel de administración (solo interfaz: los permisos se comprueban en el servidor)
  js/contenido.js  contenido publicado en Recursos
src/
  db.js            conexión a PostgreSQL (solo desde DATABASE_URL)
  migrate.js       migraciones versionadas
  security.js      hash de contraseñas, validación y límites de intentos
  api.js           rutas /api
  admin.js         rutas /api/admin (acceso, permisos y acciones del panel)
  http.js          utilidades HTTP compartidas
  mailer.js        correo opcional
migrations/        SQL versionado
server.js          servidor HTTP con cabeceras de seguridad
scripts/check.js   comprobaciones automáticas
```

## Antes de publicar en producción

- Completa los datos del titular en el Aviso legal.
- Define `CONTACT_EMAIL` y `APP_URL`.
- No subas nunca `.env`, contraseñas, tokens ni URLs de bases de datos al repositorio.

## Licencia

MIT. Consulta `LICENSE`.
