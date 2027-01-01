# dosviajerosalinfinito.com

Landing de **Dos viajeros al infinito** (Seba y Juli) y de la app DVALI. Es un Cloudflare Worker con archivos estáticos:

- `public/`: la página (`index.html`), privacidad (`privacidad.html`) e imágenes (`assets/`). Las imágenes se sirven directo, sin pasar por el Worker.
- La sección **Del blog** se llena sola con los últimos 3 artículos publicados (`/blog/ultimos.json`, que genera el repo del blog). Si no hay ninguno, no se muestra.
- `src/index.ts`: redirige `www` al dominio principal (301) y atiende el formulario, que sirve para anotarse en la lista de DVALI o hacer una consulta. `POST /api/lista` valida el mail, chequea Turnstile (antispam) y manda la anotación por mail a una dirección verificada. `POST /api/lista/celular` manda después si usa iPhone o Android; se habilita con un pase firmado que devuelve la primera llamada y vence en 1 hora. `POST /api/consulta` manda la consulta por mail, con la persona como dirección de respuesta. El link `/#contacto` abre el formulario para anotarse y `/#consulta`, para consultar.
- `wrangler.toml`: dominio `dosviajerosalinfinito.com` (y `www`), binding `ASSETS` y binding de mail `EMAIL`.

## Desarrollo

```bash
npm ci
npm run check   # TypeScript
npm test        # tests del formulario
npm run dev     # sitio local en http://localhost:8787 (el mail se simula)
```

## Puesta en marcha (una sola vez, en el panel de Cloudflare)

1. **Mail del dominio (Email Routing).** Entrá a Compute → Email Service → Email Routing y activalo para `dosviajerosalinfinito.com`. Agregá tu Gmail como dirección de destino y verificala con el mail que te llega. Creá una regla para `hola@dosviajerosalinfinito.com` que reenvíe a esa dirección.
2. **Antispam (Turnstile).** Entrá a Turnstile → Add widget, con el dominio `dosviajerosalinfinito.com` y el modo Managed. Copiá la **site key** (es pública) (ya está en `public/index.html`). La **secret key** no va en el repo (paso 3).
3. **Conectar el repo (Workers Builds).** Entrá a Workers & Pages → Create → Import a repository, elegí este repo y usá el comando de deploy `npx wrangler deploy`. En el Worker, en Settings → Variables and Secrets, agregá dos secretos:
   - `TURNSTILE_SECRET`: la secret key de Turnstile.
   - `CONTACT_TO`: la dirección verificada del paso 1, a donde llegan las anotaciones.
4. **Listo.** El primer deploy crea `dosviajerosalinfinito.com` y `www` con su certificado HTTPS automático. Desde ahí, cada push a `main` publica solo.
5. **Opcional: estadísticas sin cookies.** En Web Analytics, agregá el sitio.

## Antes de publicar

- Reemplazar los espacios marcados con borde punteado: la foto de Seba y Juli, los 4 reels y la captura del resumen del día.
- Completar `[FECHA DE PUBLICACIÓN]` y `[MAIL DE CONTACTO]` en `public/privacidad.html`.
- Los números de resultados salen del claim aprobado el 2026-12-19, con datos de noviembre y diciembre de 2026. Se actualizan a mano.
