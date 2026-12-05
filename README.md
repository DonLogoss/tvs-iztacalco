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

## Inventario con Excel
En **Inventario Refacciones**:
- **Plantilla .XLSX** – archivo vacío con la hoja «Inventario» (con formato listo) y la hoja «Instrucciones».
- **Descargar inventario** – tu inventario actual en el mismo formato, para editarlo en Excel.
- **Cargar Excel** (solo Administrador) – acepta .xlsx (Excel, Google Sheets, LibreOffice) y .csv.
  Antes de guardar muestra una revisión: nuevos, actualizados, sin cambios y errores por fila.
  El CODIGO es la llave: si existe se actualiza, si no se crea. Las celdas vacías no borran datos y
  las filas iguales no se tocan, así que el mismo archivo se puede cargar varias veces sin duplicar.

Columnas: `CONCEPTO PRODUCTO | CODIGO | PIEZAS | UBICACIÓN | MONTO PUBLICO` y, opcionales,
`CATEGORÍA | COSTO | STOCK MÍNIMO | PROVEEDOR`. También se aceptan archivos con solo las 5 primeras.

## 4. WhatsApp Auto IA (redactar con la IA de Meta y enviar)
En el módulo **WhatsApp Auto IA** el vendedor:
1. Elige al cliente (busca en CRM / Prospectos y en Postventa) o escribe nombre y número.
2. Escribe la idea con sus palabras (ej. *"avisarle que su moto ya está lista, que pase hoy antes de las 7"*),
   elige objetivo, tono y largo, y pulsa **Redactar mensaje con IA**.
3. Revisa o ajusta el texto (*Más corto, Más formal, Más cálido, Otra versión*…) y pulsa
   **Enviar por WhatsApp** o **WhatsApp Web**: se abre el chat del cliente con el mensaje listo
   y solo hay que presionar enviar.

Cada envío queda guardado (colección `whatsapp_mensajes`), en **Reportes / Auditoría** con el @usuario y,
si el destinatario es un prospecto, como acción *WhatsApp* en su historial del CRM.

Mientras la IA de Meta no esté conectada, el módulo funciona igual con el **asesor integrado**
(plantillas) y muestra el aviso "IA de Meta sin conectar".

### Activar la IA de Meta
La llave de Meta **no puede ir en `config.js`** (esa página es pública). Va guardada en Supabase, dentro de
la función segura `whatsapp-ia`, que es la que habla con la IA.

1. **Llave de Meta:** entra a https://dev.meta.ai (Meta Model API), inicia sesión y crea una llave en *API keys*.
   Es de pago por uso (cada mensaje cuesta menos de un centavo de dólar).
2. **Publicar la función:** Supabase → tu proyecto → **Edge Functions → Deploy a new function → Via Editor**.
   Nombre: `whatsapp-ia`. Borra el código de ejemplo, pega todo el contenido de
   `supabase/functions/whatsapp-ia/index.ts` y pulsa **Deploy**.
   *(Con la terminal: `supabase functions deploy whatsapp-ia --no-verify-jwt --project-ref jhnibvlswjcpyhfsgsla`)*
3. **Desactivar la verificación JWT:** en la función `whatsapp-ia` → **Details / Settings**, apaga
   *Verify JWT* (o *Enforce JWT verification*) y guarda. Es necesario porque la página usa la llave
   `sb_publishable_…`, que no es un JWT.
4. **Guardar la llave:** Edge Functions → **Secrets** → *Add new secret*: nombre `MODEL_API_KEY`, valor = tu llave de Meta.
5. **Probar:** abre WhatsApp Auto IA y pulsa *Redactar*. Arriba debe decir **"IA de Meta conectada · muse-spark-1.3"**.
   Si no, el aviso amarillo dice qué falta.

Ajustes opcionales (también como *Secrets*):
| Secreto | Para qué | Por defecto |
|---|---|---|
| `AI_MODEL` | Modelo de Meta | `muse-spark-1.3` |
| `ALLOWED_ORIGINS` | Dominios que pueden usar la función (separados por coma) | `https://donlogoss.github.io` |
| `AI_BASE_URL` | Otra API compatible con OpenAI (si tu cuenta de Meta no está disponible en tu país, por ejemplo OpenRouter con `AI_MODEL=meta/muse-spark-1.3`) | `https://api.meta.ai/v1` |
| `AI_REASONING_EFFORT` | Cuánto "piensa" el modelo: `low`, `medium`, `high` | `low` |

Privacidad: a la IA solo se envían el nombre del cliente, la idea y datos del contexto (moto, folio, etapa);
**nunca el teléfono**. Se usa el modelo estándar; no cambies a la versión `-contributor`: es más barata,
pero Meta puede usar esos mensajes para entrenar.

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
- `inventario-excel.js` – plantilla, descarga y carga de inventario en Excel
- `whatsapp-ia.js` – módulo WhatsApp Auto IA (pantalla, asesor integrado y envío por WhatsApp)
- `supabase/functions/whatsapp-ia/index.ts` – función segura que llama a la IA de Meta
- `plantilla_refacciones.csv` – plantilla para importar inventario
