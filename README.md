# Finance AI · educación financiera para jóvenes

Web educativa y gratuita sobre finanzas personales para gente joven en España: conceptos básicos, herramientas que funcionan sin registro y una cuenta opcional para guardar tus ingresos y gastos.

> **Aviso:** Esta web ofrece información educativa y general sobre finanzas personales. No constituye asesoramiento financiero, jurídico, fiscal ni de inversión. No recomendamos comprar, vender o contratar ningún producto financiero. Las decisiones económicas corresponden exclusivamente al usuario. Si necesitas asesoramiento personalizado, consulta con un profesional autorizado.

Producción: https://educacion-financiera-joven-production.up.railway.app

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

No hay pagos ni plan Pro activo: la página Pro solo anuncia ideas futuras.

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
| `schema_migrations` | migraciones aplicadas |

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
src/
  db.js            conexión a PostgreSQL (solo desde DATABASE_URL)
  migrate.js       migraciones versionadas
  security.js      hash de contraseñas, validación y límites de intentos
  api.js           rutas /api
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
