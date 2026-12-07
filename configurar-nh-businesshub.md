# Configurar `nh-businesshub.com`

**Objetivo:** que el Business Hub y el AI Advisory Forum abran en **`https://nh-businesshub.com`** y sigan protegidos por Cloudflare Access.

**Por qué:** la red del trabajo bloquea `nhbusiness.pages.dev`. El plan original era `business.nutricion.health`, pero el DNS de `nutricion.health` está en GoDaddy, junto con el correo (Microsoft 365, Resend y MailerLite). Moverlo ponía el correo en riesgo, así que Alvin compró `nh-businesshub.com` en Cloudflare (7 dic 2026). Sus servidores DNS ya son de Cloudflare (`devin` / `raina.ns.cloudflare.com`).

**Orden importante:** primero se protege la dirección con Access (Paso 1) y después se conecta al sitio (Paso 2). Así `nh-businesshub.com` nunca está abierta al público, ni un minuto.

---

## Paso 1: Proteger la dirección con Access

1. Entra a **dash.cloudflare.com** → **Zero Trust** → **Access** → **Applications**.
2. Abre la aplicación **nhbusiness** (la de producción, **no** la de las previews `*.nhbusiness.pages.dev`) y toca **Edit**.
3. En **Destinations → Public hostnames**, toca **+ Add public hostname**:
   - **Subdomain:** vacío
   - **Domain:** `nh-businesshub.com` (ahora debe aparecer en el menú)
   - **Path:** vacío
4. Repite el punto 3 con **Subdomain:** `www` y **Domain:** `nh-businesshub.com`, por si alguien escribe `www.`.
5. Toca **Save**. Las políticas existentes (los correos permitidos) se aplican también a las direcciones nuevas.

- [ ] `nh-businesshub.com` y `www.nh-businesshub.com` agregados como destinos de la aplicación y guardados.

---

## Paso 2: Conectar el dominio al sitio

1. Ve a **Workers & Pages** → proyecto **nhbusiness** → pestaña **Custom domains** → **Set up a custom domain**.
2. Escribe `nh-businesshub.com` y toca **Continue**.
3. Cloudflare propone crear el registro DNS automáticamente. Toca **Activate domain**.
4. Espera a que el estado diga **Active**. Suele tardar entre 1 y 10 minutos, porque Cloudflare emite el certificado SSL.
5. *(Opcional)* Repite con `www.nh-businesshub.com`.

- [ ] `nh-businesshub.com` aparece como **Active** en Custom domains.

---

## Paso 3: Verificar antes de usarlo

Avísale a Claude cuando esté **Active**. Claude comprueba, sin iniciar sesión, que estas direcciones **redirigen al login de Access** en vez de mostrar contenido:

- `https://nh-businesshub.com/`
- `https://nh-businesshub.com/consulting/ai-forum/`
- `https://nh-businesshub.com/consulting/ai-forum/generated/index.json`
- `https://nhbusiness.pages.dev/`, que debe seguir protegida.

Después, pruébalo tú:

- [ ] En la computadora del trabajo, `nh-businesshub.com` abre y muestra la **pantalla de login de Cloudflare**.
- [ ] Con tu correo autorizado y el código, entras al Business Hub y al foro.

> **Si en el trabajo no abre:** un dominio recién comprado puede estar bloqueado por el filtro corporativo durante las primeras semanas, hasta que lo clasifiquen. Anota el código de error que aparece en gris y prueba de nuevo en unos días. Mientras tanto, usa el cel o tu computadora personal.

---

## Paso 4: Actualizar las referencias (lo hace Claude, por PR)

Cuando todo esté verificado, Claude cambia la dirección a `nh-businesshub.com` en:

- los avisos por email del foro (workflow `ai-forum-index.yml`);
- `consulting/ai-forum/README.md`, `OPERATIONS.md` y `reglas.html`;
- `AGENTS.md`.

Va por PR y **tú lo fusionas**.

- [ ] PR de referencias fusionado.

`nhbusiness.pages.dev` seguirá funcionando igual. Los chats y agentes que conocen la dirección vieja no se rompen; los que leen el repositorio verán la nueva después del PR.

---

## Recordatorios

- **Renovación automática:** confirma que está activada en **Domains → nh-businesshub.com**, para no perder el dominio.
- **No agregues el dominio completo de tu empresa** a la política de Access, porque eso abriría el sitio a tus compañeros. Agrega solo correos individuales.
- En una computadora o cuenta del trabajo, el departamento de IT puede ver o registrar lo que abres. El sitio tiene información estratégica de Nutrición.Health.
