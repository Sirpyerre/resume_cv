# Bot de Telegram para publicar posts

Worker de Cloudflare que recibe texto y fotos por Telegram, genera un borrador
del post con IA y lo deja como Pull Request con deploy preview. Nada se publica
sin pulsar **Aprobar**. Diseno completo en
`openspec/changes/bot-telegram-publicar-post/`.

El proyecto es independiente del sitio: tiene su propio `package.json` y
lockfile de **npm**. No agregues `yarn.lock` (Netlify cambiaria a Yarn y el
deploy del sitio fallaria).

## Como se usa desde Telegram

Hay una **sesion de captura siempre abierta** por chat:

| Mensaje | Efecto |
|---|---|
| Texto, foto, album, enlace de YouTube | Se acumula en el post en curso, en el orden en que llega (la posicion de cada foto es donde la mandaste). |
| `/listo` | Cierra la sesion, genera **un** borrador y abre el PR. Queda una sesion nueva y vacia: puedes empezar el siguiente post de inmediato. |
| `/cancelar` | Descarta lo acumulado. |
| `/redactar` / `/editar` | Fija el modo del post (la IA escribe a partir de tus ideas / conserva tu texto y solo sugiere metadatos). |
| `/start` | Guia de uso. `/start <texto>` agrega ese texto. |

## Textos del bot

Lo que el bot escribe en el chat esta pensado para personas no tecnicas: sin
PR, GitHub, Netlify ni slug, breve y en tono amigable. Los textos nuevos viven en
`src/messages.ts`; un test falla si aparece jerga. El detalle tecnico de los
errores va solo a los logs del Worker.

## Botones del PR

Cada borrador llega con **Aprobar / Editar / Rechazar**; el numero de PR va en el
boton, asi que puedes tener varios borradores pendientes a la vez.

| Boton | Efecto |
|---|---|
| **Aprobar** | Fusiona el PR (squash) y Netlify publica. **Se bloquea** mientras el archivo tenga marcas `[CONFIRMAR]` y las lista. Si el PR esta en borrador, lo marca listo antes de fusionar. |
| **Editar** | Abre el modo edicion de ese PR: lo que mandes (texto y fotos nuevas) hasta `/listo` se aplica con un commit nuevo al mismo PR y se reconstruye la vista previa. `/cancelar` sale sin cambios. Requiere no tener un post nuevo a medias. |
| **Rechazar** | Cierra el PR y borra la rama. No se publica nada. |

Solo actua sobre PR **abiertos**, de ramas `post/*` hacia la rama base; un boton
de un borrador ya cerrado avisa y no hace nada. Variable `SITE_URL` (en
`wrangler.jsonc`): dominio de produccion para la URL final.

## Proteccion de rama (obligatoria antes de usar Aprobar)

El token de GitHub del bot actua como tu usuario, asi que la unica barrera real
contra un push directo a `master` es la proteccion de rama. Se uso un **ruleset**
(Settings > Rules > Rulesets > New branch ruleset):

- **Enforcement:** Active. **Bypass list: vacia** (si alguien esta en ella, el
  token del bot puede saltarse la regla).
- **Target:** la rama por defecto (`~DEFAULT_BRANCH`).
- Reglas: `Restrict deletions`, `Block force pushes` y
  **`Require a pull request before merging` con 0 aprobaciones** (con 1 o mas el bot
  no podria fusionar: no puedes aprobar tu propio PR). **Squash** debe seguir
  entre los metodos de fusion permitidos: el bot fusiona con squash.

Esto tambien bloquea tus propios push directos a `master`: trabaja con ramas y PR.
Comprobacion de solo lectura:

```bash
bash bot/scripts/check-branch-protection.sh Sirpyerre/resume_cv master
```

Esperado: `protegida: True` y reglas `deletion, non_fast_forward, pull_request`.
Con un token de admin en `GITHUB_TOKEN` (`read -s GITHUB_TOKEN; export GITHUB_TOKEN`)
tambien muestra `bypass_actors` (debe ser `[]`) y `current_user_can_bypass`
(debe ser `never`).

La sesion vive en un **Durable Object** (`ChatSession`, SQLite) y vence a las 24 h
sin actividad. `wrangler deploy` crea la clase con la migracion `v1`; no hay
nada que crear a mano. Maximo 8 fotos por post. Si falla la IA o GitHub al
cerrar, el material vuelve a la sesion para reintentar con `/listo`.

## Prueba A/B de modelos (tarea 5.5)

Compara dos modelos con TUS ideas, a ciegas, usando exactamente el flujo del bot:

```bash
cd bot
read -s ANTHROPIC_API_KEY; export ANTHROPIC_API_KEY   # tu terminal, nunca el chat
node scripts/ab-test.ts ideas.txt claude-sonnet-5-5 claude-haiku-5-5
```

Escribe `ab-A.md` y `ab-B.md` en orden al azar; lee ambos y decide **antes** de
abrir `ab-clave.json`. Cuesta centavos. `--dry` usa una IA simulada para probar el
script sin gastar. Los resultados estan en `.gitignore`.

## Comandos locales

```bash
npm install            # en la raiz: el bot importa el schema (y zod) de src/lib
cd bot
npm install
npm run typecheck
npm test
npx wrangler deploy --dry-run --outdir /tmp/wr   # valida la config sin desplegar
```

Opcional: `export WRANGLER_SEND_METRICS=false` desactiva la telemetria anonima
de Wrangler.

## 1. Crear el bot en Telegram (BotFather)

1. En Telegram abre el chat con `@BotFather`.
2. Envia `/newbot`, elige nombre y usuario (termina en `bot`).
3. BotFather responde con el **token**. Es un secreto: no lo pegues en el
   repo, en `wrangler.jsonc` ni en el chat.
4. Obtén tu `user_id` numerico (por ejemplo escribiendole a `@userinfobot`) y
   ponlo en `ALLOWED_USER_IDS` de `wrangler.jsonc` (varios ids separados por
   coma). Es un valor no sensible, pero define quien puede usar el bot.

## 2. Cargar los secretos

Los secretos viven solo en Cloudflare, nunca en el repo.

```bash
cd bot
npx wrangler login
npx wrangler secret put TELEGRAM_BOT_TOKEN       # token de BotFather
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET  # cadena aleatoria larga
npx wrangler secret put GITHUB_TOKEN             # fine-grained, solo este repo
npx wrangler secret put ANTHROPIC_API_KEY        # con tope de gasto en Anthropic
```

Genera el secreto del webhook con `openssl rand -hex 32`.

### IA (opcional hasta que quieras generar borradores)

Sin `ANTHROPIC_API_KEY` el bot solo confirma la recepcion. Con la clave
genera el borrador y manda un resumen al chat. Crea la clave en la consola de
Anthropic **con un tope de gasto mensual bajo**.

Variables no sensibles en `wrangler.jsonc`:

| Variable | Valor por defecto | Para que sirve |
|---|---|---|
| `AI_PROVIDER` | `anthropic` | Unico proveedor soportado hoy. |
| `AI_MODEL_WRITE` | `claude-sonnet-5-5` | Redacta el articulo (modo redactor). |
| `AI_MODEL_META` | `claude-haiku-5-5` | Metadatos y modo editor. |
| `RATE_LIMIT_PER_HOUR` | `60` | Mensajes por hora; una sesion usa varios mensajes por post. |

La IA no tiene herramientas: solo devuelve JSON que el codigo valida contra
el schema del blog. Tu texto en modo editor nunca pasa por la IA.

Para desarrollo local crea `bot/.dev.vars` (ya esta en `.gitignore`) con las
mismas claves en formato `NOMBRE=valor`.

### Token de GitHub

Fine-grained personal access token, **solo el repositorio del sitio**, con
permisos `Contents: Read and write` y `Pull requests: Read and write`.
Activa proteccion de rama en `master` (ver tarea 7.3).

## 3. Crear la cola y el almacen KV

```bash
npx wrangler queues create post-bot-jobs
npx wrangler kv namespace create STATE
```

El segundo comando pregunta el nombre del binding (`STATE`) y si quieres
actualizar la config automaticamente. Wrangler escribe el `id` del KV en
`wrangler.jsonc`; el id no es secreto. Responde **N** a la pregunta de usar el
recurso remoto en desarrollo local.

Orden recomendado: crear cola y KV, `npx wrangler deploy` (sin secretos el
webhook responde 401 a todo, asi que es seguro), cargar los secretos y por
ultimo registrar el webhook.

## 4. Registrar el webhook (despues de desplegar)

```bash
npx wrangler deploy
# Sustituye TOKEN, SECRET y la URL del Worker:
curl "https://api.telegram.org/botTOKEN/setWebhook" \
  --data-urlencode "url=https://pedro-post-bot.SUBDOMINIO.workers.dev" \
  --data-urlencode "secret_token=SECRET"
```

## Rollback

```bash
curl "https://api.telegram.org/botTOKEN/deleteWebhook"
```

Y revoca el token de GitHub. El sitio no depende del bot.
