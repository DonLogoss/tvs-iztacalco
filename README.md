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
5. Crea los usuarios en **Authentication → Users** (ver la sección *Usuarios*).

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
   *(Con la terminal: `supabase functions deploy whatsapp-ia --project-ref jhnibvlswjcpyhfsgsla`)*
3. **Verificación:** la función solo responde a usuarios con sesión iniciada en la página y con rol
   asignado; lo comprueba ella misma, así que *Verify JWT* puede quedar activado o desactivado.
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

## 5. Modo Taller (técnicos, Just In Time)
Pantalla grande y sencilla para llevar cada moto paso a paso. Se abre desde **Postventa / Servicio →
Modo Taller (técnicos)** o tocando el estado de cualquier orden. En el celular conviene guardar en la
pantalla de inicio: `https://donlogoss.github.io/tvs-iztacalco/#taller`

Cada paso tiene un **candado**: el botón para avanzar no se activa hasta que está lo que ese paso pide.

| Paso | Para avanzar se necesita |
|---|---|
| Recepción | Técnico asignado, km, gasolina, 5 fotos (frente, atrás, lados, tablero) y firma del cliente |
| Diagnóstico | Diagnóstico escrito y piezas necesarias (o «No requiere piezas») |
| Cotización | Total > $0 y respuesta del cliente (autorizó/rechazó, cómo y quién). Si faltan piezas en inventario: fecha estimada de llegada → pasa a *Esperando Refacción* |
| Esperando Refacción | Marcar cada pieza cuando llega |
| En Reparación | Piezas marcadas como instaladas, trabajo realizado y **Terminé**; luego control de calidad hecho por **otra persona** (no el mismo técnico) |
| Listo | Forma de pago, monto (igual o mayor al total), quién recoge y su firma |

- **Me falta algo**: el técnico avisa qué le falta (pieza, herramienta, duda, autorización); la orden se
  pone en rojo para todos hasta que alguien toca *Ya se resolvió*.
- **Regresar de fase**: devuelve la orden a cualquier fase anterior (ej. de *En Reparación* a *Cotización* o
  *Diagnóstico*). Pide el motivo, que queda en la bitácora y en Reportes / Auditoría.
  - Se conservan fotos, firma del cliente, diagnóstico, piezas, mano de obra y trabajo realizado.
  - Si vuelve a *Cotización* o antes, el cliente tiene que **autorizar de nuevo**. Las piezas que ya habían
    llegado no se vuelven a pedir.
  - Si vuelve a *En Reparación* o antes, se repite el control de calidad.
  - Una orden **Entregada** solo la reabre un Administrador; el pago anterior queda guardado.
- **Etiqueta QR**: se imprime por orden para amarrarla a la llave. Al escanearla con el celular se abre esa
  orden directo (después de iniciar sesión).
- **WhatsApp**: botones con el mensaje listo para mandar la cotización o avisar que la moto está lista.
- Cada cambio queda en la **bitácora** de la orden (quién y cuándo) y en Reportes / Auditoría.
- En el formulario de Postventa el estado ya no se puede cambiar a mano: se avanza en Modo Taller.
- Las fotos se guardan en la colección `postventa_fotos` (una por registro).

**Activar los candados también en la base de datos** (recomendado): en Supabase → **SQL Editor → New
query**, pega todo `taller-jit.sql` y pulsa **Run**. Así nadie, salvo un Administrador, puede saltarse
pasos aunque lo intente por fuera de la pantalla. El Administrador sí puede corregir cualquier orden.
Si ya lo habías ejecutado antes del 21 de diciembre de 2026, **ejecútalo otra vez**: la versión anterior no deja
que los técnicos regresen una orden de fase.

### Pieza nueva (no está en inventario)
Si una orden necesita una pieza que la agencia no tiene y se va a comprar, en **Modo Taller → Diagnóstico**
(o en el formulario de servicio, junto a *Refacciones*) se usa **+ Pieza nueva**:

- Se escribe el nombre, el **costo** (lo que pagó la agencia), el **precio al público** y, opcional, el proveedor.
- La pieza queda dada de alta en **Inventario Refacciones** (sale en *Descargar inventario* con su COSTO) con
  **0 piezas**, código automático (`RF-BAL-002`…) y ubicación `SIN-UBI`. Se agrega a la orden, que la marca como
  *falta* hasta que llega (paso *Esperando Refacción*).
- Si ya existe una pieza con ese nombre, la ventana la muestra para usarla en lugar de duplicarla.
- Cualquier usuario puede darla de alta; queda en Reportes / Auditoría quién lo hizo y para qué orden.

## 6. Cupo del taller (motos en agencia)
En **Postventa / Servicio** hay una tarjeta *Motos en agencia · cupo del taller* que muestra cuántas motos
están en servicio contra el límite (ej. `3 / 5`).

- **Cuentan** las órdenes en Recepción, Diagnóstico, Cotización, Esperando Refacción y En Reparación.
- Al pasar a **Listo** (o Entregado) la moto **deja de contar** y libera su lugar.
- Llenar el cupo **no bloquea nada**: la tarjeta cambia a *Cupo lleno* (ámbar) o *Cupo excedido* (rojo) y se
  pueden seguir recibiendo motos.
- El límite base es **5**. Solo el **Administrador** lo cambia con el botón *Cambiar límite*; el cambio queda en
  Reportes / Auditoría. Se guarda en la colección `configuracion` (registro con `clave: "cupo_taller"`).

**Candado en la base de datos** (opcional): en Supabase → **SQL Editor → New query**, pega todo
`cupo-taller.sql` y pulsa **Run**. Así solo un Administrador puede cambiar el límite aunque lo intente por
fuera de la pantalla.

## 7. Seguimiento para el cliente (QR)
El cliente ve desde su celular en qué paso va su moto, sin contraseña: recepción, diagnóstico,
cotización, refacción, reparación, lista y entregada, con fechas y la entrega estimada. La página
se actualiza sola cada minuto.

**Activarlo (una sola vez):** Supabase → **SQL Editor** → **New query**, pega todo `seguimiento.sql`
y pulsa **Run**. Mientras no se ejecute, la página dice «Seguimiento aún no activado».

**Cómo le llega al cliente:**
- Al imprimir la **🏷 Etiqueta QR** en Modo Taller sale también un talón **«Sigue tu moto»** para el
  cliente (la etiqueta de la llave sigue igual).
- Botón **📱 Seguimiento cliente** en la orden: QR en pantalla para que lo escanee ahí mismo, copiar
  enlace, enviarlo por WhatsApp, verlo como cliente o imprimir el talón.
- Los mensajes de WhatsApp de Modo Taller (cotización, esperando pieza, lista) ya llevan el enlace.

**Qué ve el cliente:** folio, su primer nombre, moto, placas, tipo de servicio, estado y fechas.
Nunca teléfono, correo, VIN, precios, fotos, firmas ni notas internas. El enlace lleva un código
aleatorio de la orden que no se puede adivinar (el folio solo no abre nada).

**Contacto (opcional):** en `config.js` llena `AGENCIA_WHATSAPP` y/o `AGENCIA_TELEFONO` para que el
cliente vea los botones «Escribir al taller por WhatsApp» y «Llamar al taller».

## Usuarios
El acceso usa **Supabase Auth**: cada persona entra con su **correo y contraseña**. Las contraseñas las
guarda Supabase cifradas (hash); la página nunca las ve ni las guarda.

**Agregar un usuario**
1. Supabase → **Authentication → Users → Add user → Create new user**.
2. Escribe el correo y una contraseña, deja marcado **Auto confirm user** y pulsa **Create user**.
3. Asígnale su rol en **SQL Editor** (roles: `Administrador`, `Vendedor`, `Cajero`, `Postventa`):
   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"rol":"Vendedor","nombre":"Nombre a mostrar"}'::jsonb
   where email = 'correo@ejemplo.com';
   ```
   Un usuario sin rol no puede entrar ni leer datos.

En la página, la sección **Usuarios y Roles** muestra a todos los empleados la lista de usuarios con su
rol (solo consulta, sin contraseñas). Los datos salen de la función `tvs_usuarios()` de `seguridad.sql`.

**Quitar el acceso:** en Authentication → Users, abre el usuario y usa *Ban user* o *Delete user*.
**Cambiar mi contraseña (desde la página):** cada usuario puede cambiar la suya con el botón de llave
junto a *Cerrar sesión* (en el celular: menú → *Cambiar mi contraseña*). Pide la contraseña actual, la
nueva (mínimo 8 caracteres) y confirmarla. En Reportes / Auditoría queda «X cambió su contraseña»
(nunca la contraseña). Código: `cambiar-contrasena.js` y `TVS_AUTH.cambiarPassword` en `supabase-api.js`.

**Si alguien olvidó su contraseña:** no se puede ver (está cifrada). El administrador le pone una nueva en
Supabase → **SQL Editor**:
```sql
update auth.users
set encrypted_password = extensions.crypt('NuevaClave2026', extensions.gen_salt('bf'))
where email = 'correo@ejemplo.com';
```
Después la persona entra con esa y la cambia por una suya con el botón de llave.

En **Authentication → Sign In / Providers** debe estar **desactivado** *Allow new users to sign up*,
para que nadie pueda crearse una cuenta por su cuenta.

## Seguridad
- La tabla `records` tiene reglas RLS (`seguridad.sql`): sin sesión no se puede leer ni escribir nada,
  la auditoría no se puede editar ni borrar y la colección vieja `usuarios` queda bloqueada.
- La llave `sb_publishable_…` de `config.js` es pública por diseño; lo que protege los datos son las reglas RLS.
- Nunca pongas en este repositorio la llave `service_role` / `sb_secret_…` ni contraseñas.
- Todos los usuarios con rol pueden ver todos los datos; los permisos por rol de cada módulo se aplican en la
  pantalla. Si se necesita, el siguiente paso es limitar en RLS qué colecciones ve cada rol.

## Archivos
- `index.html` – el sistema
- `config.js` – URL y llave de Supabase (**editar**)
- `supabase-api.js` – adaptador que sustituye el servidor de Meta AI por Supabase
- `supabase.sql` – crea la tabla en Supabase (incluye las reglas de seguridad)
- `seguridad.sql` – solo las reglas de seguridad, para un proyecto que ya existe
- `inventario-excel.js` – plantilla, descarga y carga de inventario en Excel
- `whatsapp-ia.js` – módulo WhatsApp Auto IA (pantalla, asesor integrado y envío por WhatsApp)
- `taller-jit.js` – Modo Taller: pasos con candados, vista de técnico, alertas, fotos, firmas y etiqueta QR
- `taller-jit.sql` – candados de Modo Taller en la base de datos (ejecutar una vez en Supabase)
- `pieza-nueva.js` – dar de alta en inventario una pieza que no se tenía, desde una orden de servicio
- `cambiar-contrasena.js` – ventana «Cambiar mi contraseña» para que cada usuario cambie la suya
- `cupo-taller.js` – cupo del taller: límite de motos en agencia (lo cambia solo el Administrador)
- `cupo-taller.sql` – candado opcional para que solo el Administrador cambie el límite en la base de datos
- `seguimiento.html` – página pública de seguimiento para el cliente (se abre con el QR o el enlace)
- `seguimiento.sql` – función `tvs_seguimiento()` que da solo los datos de seguimiento (ejecutar una vez en Supabase)
- `qrcode-generator.js` – librería MIT para dibujar el QR de la etiqueta
- `supabase/functions/whatsapp-ia/index.ts` – función segura que llama a la IA de Meta
- `plantilla_refacciones.csv` – plantilla para importar inventario
