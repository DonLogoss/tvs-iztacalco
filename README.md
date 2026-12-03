# TVS Iztacalco – Sistema

Sistema de inventario, ventas, facturación, CRM, postventa y usuarios.
Datos compartidos en **Supabase**, página publicada en **GitHub Pages** (y opcionalmente incrustada en Google Sites).

## 1. Crear la base de datos (Supabase, gratis)
1. Entra a https://supabase.com → **Start your project** → crea un proyecto (anota la contraseña de BD).
2. En el proyecto: **SQL Editor → New query**, pega todo el contenido de `supabase.sql` y pulsa **Run**.
3. Ve a **Project Settings → API** y copia:
   - **Project URL** (ej. `https://abcd1234.supabase.co`)
   - **anon public** key
4. Abre `config.js` y pega esos dos valores.

La primera vez que alguien abra el sistema se crean solos los productos de ejemplo y los usuarios iniciales.

## 2. Publicar en GitHub Pages
1. Crea un repositorio en https://github.com/new (ej. `tvs-iztacalco`).
2. Sube esta carpeta (`git push`, ver abajo).
3. En el repo: **Settings → Pages → Source: Deploy from a branch → `main` / root → Save**.
4. En 1–2 minutos queda en `https://TU-USUARIO.github.io/tvs-iztacalco/`.

```
git remote add origin https://github.com/TU-USUARIO/tvs-iztacalco.git
git push -u origin main
```

## 3. (Opcional) Ponerlo en Google Sites
Google Sites → **Insertar → Incorporar → Por URL** → pega la dirección de GitHub Pages.
(No pegues el código de `index.html`: es muy grande y Google Sites lo bloquea.)

## Usuarios iniciales
| Usuario | Rol |
|---|---|
| admin | Administrador |
| vendedor1, vendedor2 | Vendedor |
| postventa1 | Postventa |
| cajero1 | Cajero |

Contraseñas iniciales: `admin123` (admin) y `tvs123` (los demás).
**Cámbialas todas en el módulo Usuarios en cuanto el sistema esté en línea.**

## ⚠ Seguridad – léelo
El programa (generado originalmente con Meta AI) valida el login **en el navegador**. Por eso la
llave `anon` de Supabase en `config.js` permite leer y escribir la tabla `records`, incluidas las
contraseñas de los usuarios. Una persona con conocimientos técnicos que abra la página podría verlas.

Recomendaciones:
- No reutilices aquí contraseñas de correo, banco, etc.
- No compartas el enlace fuera del equipo.
- Si se necesita seguridad real, el siguiente paso es migrar el login a **Supabase Auth** con
  políticas RLS por rol (requiere modificar el programa).

## Archivos
- `index.html` – el sistema
- `config.js` – URL y llave de Supabase (**editar**)
- `supabase-api.js` – adaptador que sustituye el servidor de Meta AI por Supabase
- `supabase.sql` – crea la tabla en Supabase
- `plantilla_refacciones.csv` – plantilla para importar inventario
