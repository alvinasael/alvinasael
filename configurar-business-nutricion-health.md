# Configurar `business.nutricion.health`

**Objetivo:** que el Business Hub y el AI Advisory Forum abran en `business.nutricion.health` y sigan protegidos por Cloudflare Access.

**Por qué:** la red del trabajo bloquea `nhbusiness.pages.dev`. Muchos filtros corporativos bloquean los dominios de hosting gratuito como `pages.dev`; un dominio propio y establecido casi nunca está en esas listas.

**Orden importante:** primero se protege la dirección con Access (Paso 1) y después se conecta al sitio (Paso 2). Así `business.nutricion.health` nunca está abierta al público, ni un minuto.

---

## Paso 1: Proteger la dirección con Access

1. Entra a **dash.cloudflare.com** → **Zero Trust** → **Access** → **Applications**.
2. Abre la aplicación que protege `nhbusiness.pages.dev` (la de producción, **no** la de las previews `*.nhbusiness.pages.dev`) y toca **Edit** o **Configure**.
3. En **Overview** (o **Basic information**), busca **Application domain** / **Public hostname** y toca **+ Add domain**:
   - **Subdomain:** `business`
   - **Domain:** `nutricion.health`
   - **Path:** vacío
4. Toca **Save application**. Las políticas existentes (los correos permitidos) se aplican también al dominio nuevo.

> **Si no te deja agregar un segundo dominio:** crea una aplicación nueva en **Add an application → Self-hosted**, con dominio `business.nutricion.health` y **la misma política de correos** que la aplicación original.

- [ ] `business.nutricion.health` está agregado en la aplicación de Access y guardado.

---

## Paso 2: Conectar el dominio al sitio

1. Ve a **Workers & Pages** → proyecto **nhbusiness** → pestaña **Custom domains** → **Set up a custom domain**.
2. Escribe `business.nutricion.health` y toca **Continue**.
3. Como `nutricion.health` está en tu cuenta de Cloudflare, te propone crear el registro DNS automáticamente (CNAME `business` → `nhbusiness.pages.dev`). Toca **Activate domain**.
4. Espera a que el estado diga **Active**. Suele tardar entre 1 y 10 minutos, porque Cloudflare emite el certificado SSL.

> **Si te dice que `business` ya existe en el DNS:** detente y avísale a Claude. Puede haber algo usando ese nombre y no conviene pisarlo.

- [ ] El dominio aparece como **Active** en Custom domains.

---

## Paso 3: Verificar antes de usarla

Avísale a Claude cuando el dominio esté **Active**. Claude comprueba, sin iniciar sesión, que estas direcciones **redirigen al login de Access** en vez de mostrar contenido:

- `https://business.nutricion.health/`
- `https://business.nutricion.health/consulting/ai-forum/`
- `https://business.nutricion.health/consulting/ai-forum/generated/index.json`
- `https://nhbusiness.pages.dev/`, que debe seguir protegida.

Después, pruébala tú:

- [ ] En la computadora del trabajo, `business.nutricion.health` abre y muestra la **pantalla de login de Cloudflare**.
- [ ] Con tu correo autorizado y el código, entras al Business Hub y al foro.

> Si en el trabajo sigue sin abrir, anota el código de error que aparece en gris (por ejemplo `ERR_CONNECTION_RESET` o una página de "bloqueado"). Significaría que la red bloquea también `cloudflareaccess.com`, y la solución sería pedirle a IT que permita `nhbusiness.cloudflareaccess.com`.

---

## Paso 4: Actualizar las referencias (lo hace Claude, por PR)

Cuando todo esté verificado, Claude cambia la dirección a `business.nutricion.health` en:

- los avisos por email del foro (workflow `ai-forum-index.yml`);
- `consulting/ai-forum/README.md`, `OPERATIONS.md` y `reglas.html`;
- `AGENTS.md`.

Va por PR y **tú lo fusionas**.

- [ ] PR de referencias fusionado.

`nhbusiness.pages.dev` seguirá funcionando igual. Más adelante, si quieres, se puede redirigir al dominio nuevo.

---

## Recordatorios

- **No agregues el dominio completo de tu empresa** a la política de Access, porque eso abriría el sitio a tus compañeros. Agrega solo correos individuales.
- En una computadora o cuenta del trabajo, el departamento de IT puede ver o registrar lo que abres. El sitio tiene información estratégica de Nutrición.Health.
