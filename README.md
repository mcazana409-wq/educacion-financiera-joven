# Pasta Clara · educación financiera para jóvenes

Web educativa, gratuita y responsive sobre finanzas personales para gente joven en España. Explica lo básico (presupuesto, ahorro, gastos, deuda, inversión y fondo de emergencia) e incluye dos herramientas sencillas que funcionan **solo en tu navegador**.

> **Aviso:** Esta web ofrece información educativa y general sobre finanzas personales. No constituye asesoramiento financiero, jurídico, fiscal ni de inversión. No recomendamos comprar, vender o contratar ningún producto financiero. Las decisiones económicas corresponden exclusivamente al usuario. Si necesitas asesoramiento personalizado, consulta con un profesional autorizado.

“Pasta Clara” es un nombre de trabajo; puedes cambiarlo buscando y reemplazando el texto en `public/`.

## Funciones

| Página | Qué hace |
|---|---|
| `index.html` | Inicio: qué es la web, accesos a conceptos y herramientas, adelanto del plan Pro. |
| `conceptos.html` | Seis conceptos explicados con “en una frase”, ejemplo y “ojo con esto”. |
| `registro.html` | Registro de ingresos y gastos por mes y categoría, con resumen, barras por categoría, exportación a CSV y botón para borrar todo. Datos en `localStorage`. |
| `calculadora.html` | Reparto del ingreso en porcentajes (50/30/20 de ejemplo, editable), comprobación de gastos fijos y meses aproximados para reunir un objetivo. Datos en `localStorage`. |
| `recursos.html` | Herramientas de la web y enlaces a fuentes públicas oficiales (Banco de España, CNMV, Finanzas para Todos). |
| `pro.html` | Página “Próximamente” del plan Pro. **No hay pagos implementados.** |
| `contacto.html` | Prepara un correo en la app del usuario (`mailto:`). No envía ni guarda nada en el servidor. |
| `privacidad.html` | Política de privacidad básica. |
| `aviso-legal.html` | Aviso legal y carácter educativo. Contiene campos `[entre corchetes]` que el titular debe completar. |

### Privacidad por diseño

- Sin cuentas, sin cookies de seguimiento, sin analítica, sin fuentes ni scripts de terceros.
- Lo que el usuario escribe en las herramientas se guarda en `localStorage` de su navegador y nunca se envía al servidor.
- El servidor añade cabeceras de seguridad (CSP estricta, `X-Frame-Options`, `nosniff`, etc.).

### Preparado para un plan Pro

`pro.html` y el bloque de la portada están listos para añadir más adelante un plan de pago. Si se implementa, habrá que: elegir una pasarela de pago, guardar las claves solo como variables de entorno (nunca en el código), pedir consentimiento para cualquier dato que salga del navegador y actualizar `privacidad.html` y `aviso-legal.html`.

## Ejecutar en local

Requisitos: [Node.js](https://nodejs.org/) 18 o superior. No hay dependencias que instalar.

```bash
git clone https://github.com/mcazana409-wq/educacion-financiera-joven.git
cd educacion-financiera-joven
npm start
# Abre http://localhost:3000
```

Opcional: copia `.env.example` como `.env` y define tus valores. `server.js` no lee `.env` por sí mismo; pásalas al arrancar, por ejemplo:

```bash
CONTACT_EMAIL=hola@tudominio.es PORT=8080 npm start
```

Comprobaciones automáticas (aviso legal en todas las páginas, recursos locales, búsqueda de secretos):

```bash
npm test
```

También puedes abrir `public/index.html` directamente en el navegador: todo funciona salvo la sustitución del email de contacto.

## Variables de entorno

| Variable | Obligatoria | Descripción |
|---|---|---|
| `PORT` | No | Puerto del servidor (por defecto 3000). Railway la define automáticamente. |
| `CONTACT_EMAIL` | No | Email que se muestra en Contacto. Si no se define, se muestra `contacto@example.com`. |

Nunca subas un archivo `.env` real: `.gitignore` ya lo excluye.

## Desplegar en Railway

1. Entra en [railway.com](https://railway.com) e inicia sesión con tu cuenta de GitHub.
2. **New Project → Deploy from GitHub repo** y elige `educacion-financiera-joven`.
3. Railway detecta el proyecto Node.js y usa `railway.json`: arranca con `npm start` y comprueba la salud en `/health`.
4. En **Variables**, añade `CONTACT_EMAIL` si quieres mostrar tu email real (opcional). No hace falta definir `PORT`.
5. En **Settings → Networking**, pulsa **Generate Domain** para obtener una URL pública, o conecta tu propio dominio.
6. Cada `git push` a la rama principal vuelve a desplegar automáticamente.

Alternativa por línea de comandos (CLI de Railway):

```bash
npm i -g @railway/cli
railway login
railway init        # crea el proyecto
railway up          # sube y despliega
railway domain      # genera la URL pública
```

## Estructura

```
.
├── public/            # Web estática (HTML, CSS, JS, imágenes)
│   ├── css/styles.css
│   └── js/            # main.js, registro.js, calculadora.js, contacto.js
├── scripts/check.js   # Comprobaciones (npm test)
├── server.js          # Servidor estático sin dependencias
├── railway.json       # Configuración de despliegue en Railway
├── .env.example       # Variables de ejemplo (sin valores reales)
├── AVISO_LEGAL.md
└── LICENSE            # MIT
```

## Antes de publicar en producción

- Completa los datos del titular en `public/aviso-legal.html` (exigidos por la LSSI-CE en España).
- Define `CONTACT_EMAIL` con una dirección real.
- Revisa que los enlaces de `recursos.html` siguen activos.

## Licencia

Código bajo licencia [MIT](LICENSE). Consulta también [AVISO_LEGAL.md](AVISO_LEGAL.md).
