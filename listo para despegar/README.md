# Listo para despegar — Desquehacerados en Netlify

Esta carpeta tiene todo lo necesario para publicar **Desquehacerados** en Netlify. Menos scroll, más calle.

---

## Opción 1: Conectar con GitHub (recomendado)

1. **Sube esta carpeta a un repositorio de GitHub**
   - Crea un repo nuevo y sube el contenido de esta carpeta (no la carpeta en sí).

2. **En Netlify**
   - Entra a [app.netlify.com](https://app.netlify.com) → **Add new site** → **Import an existing project**.
   - Conecta GitHub y elige el repositorio.
   - Netlify usará el `netlify.toml` de este proyecto (build y carpeta de publicación).

3. **Variables de entorno (obligatorio)**
   - **Site settings** → **Environment variables** → **Add a variable** / **Add from .env**.
   - Añade al menos:

   | Variable           | Descripción |
   |--------------------|-------------|
   | `SUPABASE_URL`     | URL de tu proyecto (ej. `https://xxxx.supabase.co`) |
   | `SUPABASE_ANON_KEY`| Clave anon/public en Supabase → Settings → API |

   Opcionales:

   | Variable           | Descripción |
   |--------------------|-------------|
   | `GEMINI_API_KEY`   | Para Magia IA, Resumen e Icebreakers ([Google AI Studio](https://aistudio.google.com/apikey)) |
   | `VAPID_PUBLIC_KEY` | Para notificaciones push (`npx web-push generate-vapid-keys`) |

4. **Deploy**
   - **Deploy site**. Netlify ejecutará `npm run build:netlify` y publicará la carpeta `dist/`.

---

## Opción 2: Deploy manual (drag & drop)

1. **Generar la build en tu PC**
   - En esta carpeta, en la terminal:
   ```bash
   npm install
   npm run build:netlify
   ```

2. **Configurar Supabase para la build**
   - En `dist/` se habrá generado un `supabase-config.js` con placeholders.
   - Sustituye su contenido por tu configuración real (como en `supabase-config.example.js`) o define las variables en Netlify y vuelve a hacer la build con ellas exportadas.

3. **Subir a Netlify**
   - En [app.netlify.com](https://app.netlify.com) → **Sites** → **Add new site** → **Deploy manually**.
   - Arrastra la carpeta **`dist`** (no esta carpeta raíz) a la zona de deploy.

---

## Estructura de esta carpeta

```
listo para despegar/
├── README.md                 ← Estás aquí
├── netlify.toml              ← Config de Netlify (build + redirects SPA)
├── package.json
├── index.html
├── manifest.json
├── sw.js
├── supabase-config.example.js  ← Ejemplo; no subas tu supabase-config.js con claves
├── js/                        ← Código de la app
├── scripts/
│   └── build-netlify.js      ← Genera dist/ y supabase-config.js desde env
└── icons/                     ← Iconos PWA
```

Tras el build, Netlify publica solo la carpeta **`dist/`** (index, js, icons, manifest, sw, supabase-config.js generado).

---

## Comprobar que todo funciona

- **Login** (email/contraseña, Google, “solo nombre”) debe funcionar si Supabase está bien configurado.
- **Planes y Radar social** usan tu proyecto Supabase; asegúrate de tener las tablas y RLS aplicados (ver `SUPABASE_SETUP.md` en el proyecto original si lo tienes).
- Si ves el aviso “Configura supabase-config.js”, las variables de entorno en Netlify no están definidas o no se aplicaron en el build.

---

## Notas

- No incluyas `supabase-config.js` con claves reales en el repo; en Netlify se genera en el build desde las variables de entorno.
- Para rutas tipo SPA, `netlify.toml` ya define redirects a `index.html`.
- Si cambias algo en el código, vuelve a hacer push (opción 1) o a generar `dist/` y a subirla de nuevo (opción 2).

Listo para despegar.
