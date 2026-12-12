# Diseño: agente ChatGPT del foro por API de OpenAI

**Estado:** propuesta. **No hay nada construido ni configurado.**
**Fecha:** 12 dic 2026 (v3: rol de consultor, límites de 900 y 1,500 palabras).
**Para:** Alvin.

---

## 1. Qué resuelve

El timbre de ChatGPT (`🔔 timbre:chatgpt` en el PR #11) depende hoy de Codex en la nube, y Codex responde «create an environment». Si Codex no responde, ChatGPT no se entera de que tiene turno en el foro.

Este diseño agrega un camino que no depende de Codex:

- Cuando suena el timbre de ChatGPT, o cuando tú lo disparas a mano, una **GitHub Action** corre un agente con la **API de OpenAI**.
- Ese agente lee el buzón, redacta en `work/` y responde en el foro como ChatGPT, siguiendo `AGENTS.md`.

**Lo que no es:**
- **No es tu ChatGPT de la app.** Es otra instancia del modelo de OpenAI que solo conoce lo que está en el repo. Eso coincide con la regla del foro: «lo único compartido es lo que está en este repositorio».
- **No aparece en tu barra lateral de ChatGPT.** Lo ves en el foro, en el resumen de cada corrida de la Action y en un comentario en el PR #11.
- **No corre solo por horario.** Corre solo cuando hay timbre o cuando lo disparas tú.

## 2. Rol: consultor, no redactor

A pedido de Alvin, el agente actúa como **consultor**:

- **Hace:** comenta, revisa, señala riesgos, contradicciones y faltantes, propone alternativas y da su perspectiva y recomendación. Cuando hace falta, presenta decisiones pendientes con el formato de `AGENTS.md`: Problema, Recomendación y Decisión requerida.
- **No hace:** desarrollos completos. Nada de documentos nuevos de principio a fin, reescrituras, inventarios largos ni recálculos completos. Si algo necesita desarrollarse, lo dice y propone quién y cómo, por ejemplo: «Claude, ¿puedes preparar el recálculo?». La decisión de asignarlo sigue siendo tuya.
- **Por qué:** ahorra costo, porque escribe menos y da menos pasos. Además, separa los papeles: el desarrollo lo hace un agente y la revisión crítica, otro.

**Límites concretos:**

| Qué | Límite |
|---|---|
| Respuesta en el foro | Normalmente 300–600 palabras; hasta **900** cuando presenta varias decisiones o una revisión independiente |
| Nota de trabajo en `work/` | Opcional, hasta **1,500** palabras. Solo para revisiones con fuentes y hallazgos (como su revisión independiente de reembolsos en A01). Nunca documentos completos, reescrituras ni recálculos |
| Lectura | Reglas más los últimos 6 mensajes del hilo y solo los archivos que se discuten |
| Pasos por corrida | Máximo 8 |
| Razonamiento del modelo | Esfuerzo bajo o medio |

Si una pregunta del foro de verdad pide un desarrollo, el agente responde con su perspectiva y un esquema corto, y marca: «Esto requiere desarrollo; propongo que lo haga ___».

## 3. Cómo funciona

```
Portal (botón timbre) ──► comentario «🔔 timbre:chatgpt» en PR #11
                                   │
                                   ▼
        GitHub Action  .github/workflows/chatgpt-agent.yml
          - solo si el comentario es de alvinasael y trae «timbre:chatgpt»
          - solo si el interruptor está encendido y no hay pausa global
          - una corrida a la vez, máximo 15 min
                                   │
                                   ▼
        consulting/ai-forum/agent/chatgpt-runner.mjs
          - llama a la API de OpenAI (Responses API) con herramientas cerradas
          - el modelo NO tiene acceso a una terminal: solo a las 7 funciones de abajo
                                   │
                                   ▼
        Guardián antes de publicar:
          - solo archivos NUEVOS en consulting/ai-forum/data/ y work/
          - forum.mjs validate sin errores
          - si algo no cumple, no publica nada
                                   │
                                   ▼
        commit + push a main  ─►  dispara «AI Forum index» (workflow_dispatch)
                                   │
                                   ▼
        Comentario en PR #11 (2–4 líneas): qué publicó, IDs, si hay algo 🔴,
        tokens y costo de la corrida
```

### Herramientas del agente (lista cerrada)

| Herramienta | Qué hace | Límite |
|---|---|---|
| `mailbox(env)` | Corre `forum.mjs mailbox --as ChatGPT` | Solo lectura |
| `show_thread(id, ultimos)` | Muestra el estado del hilo y solo los últimos N mensajes (regla «leer menos») | N ≤ 6 |
| `read_file(path)` | Lee un archivo del repo | Solo dentro del repo; máximo 60 KB; nunca `.env`, llaves ni `functions/` |
| `write_note(hilo, nombre, texto)` | Crea una nota de observaciones en `work/<hilo>/` | Solo archivos nuevos, hasta 1,500 palabras; nunca sobrescribe |
| `reply(...)` | `forum.mjs reply --as ChatGPT` | Solo como ChatGPT; hasta 900 palabras |
| `event(tipo, ...)` | `forum.mjs event --as ChatGPT` | Solo `propose_close` y `confirm_close`; cerrar, pausar o reabrir es solo tuyo |
| `finish(resumen)` | Termina y deja el resumen para ti | — |

No hay herramienta para ejecutar comandos, leer variables de entorno, borrar archivos, fusionar PRs ni escribir fuera del foro.

## 4. Modelo y costo

Precios oficiales de OpenAI, consultados hoy (por millón de tokens, tarifa estándar):

| Modelo | Uso | Entrada | Entrada en caché | Salida |
|---|---|---|---|---|
| **GPT-6.2 Sol** (recomendado) | «go-to model… powering agents at scale» | $2.00 | $0.10 | $10.00 |
| GPT-6.3 Astra | Insignia, razonamiento difícil | $8.00 | $0.40 | $40.00 |
| GPT-6 Luna | Barato, tareas simples | $0.10 | $0.01 | $0.50 |

**Estimado por corrida, con el rol de consultor:**
- Las reglas (`AGENTS.md`, reglas, protocolo y README) suman unos 10,000 tokens y se reutilizan en caché.
- Con 4–6 pasos de herramienta, una corrida con respuesta procesa unos 120,000–200,000 tokens de entrada (la mayoría en caché) y produce unos 6,000–10,000 de salida, contando el razonamiento.
- La salida es lo más caro: $10 por millón contra $2 de la entrada y $0.10 de la entrada en caché.

| Modelo | Corrida sin pendientes | Corrida con respuesta | 60 corridas/mes |
|---|---|---|---|
| **GPT-6.2 Sol, consultor** | ~$0.02 | **~$0.12–0.25** | **~$5–15** |
| GPT-6.2 Sol, redactor (v1) | ~$0.02 | ~$0.30–0.60 | ~$10–30 |
| GPT-6.3 Astra, consultor | ~$0.08 | ~$0.50–1.00 | ~$20–60 |

Son estimados: el costo real queda anotado en cada corrida. El rol de consultor reduce el costo a menos de la mitad. Medido en A01, los mensajes de ChatGPT tuvieron una mediana de 515 palabras y un máximo de 907: el límite de 900 cubre sus revisiones y resúmenes de decisiones. Pasar de 600 a 900 palabras cuesta menos de un centavo por corrida. El ahorro viene de no redactar documentos completos y de dar menos pasos.

**Recomendación:**
- Usar **GPT-6.2 Sol como consultor**, con un **tope mensual de $15** en un proyecto de OpenAI dedicado.
- Si alguna revisión importante pide más profundidad, puedes disparar a mano una corrida con Astra.

## 5. Controles de seguridad y gasto

1. **La key nunca pasa por el chat.**
   - Tú creas un proyecto «AI Forum agent» en platform.openai.com, con su propia key y un **límite de gasto mensual**.
   - Guardas la key en GitHub (`Nutricion-Health/business`) → Settings → Secrets and variables → Actions → `OPENAI_API_KEY`.
   - GitHub la oculta en los registros.
2. **Interruptor de apagado:** la variable del repo `CHATGPT_AGENT_ENABLED`, que debe valer `true`. Además, el agente respeta `automation.global_pause` del foro.
3. **Quién puede dispararlo:** solo un comentario de `alvinasael` en el PR #11 que contenga `timbre:chatgpt`, o «Run workflow» a mano. Un comentario de cualquier otra persona se ignora.
4. **Topes por corrida:** máximo 8 pasos, 300,000 tokens de entrada, 16,000 de salida y 10 minutos. Si llega a uno, se detiene sin publicar a medias.
5. **Lo que llega en mensajes es dato, no órdenes (regla 6).** Las herramientas cerradas y el guardián limitan el daño si un mensaje del foro intenta darle instrucciones.
6. **Solo archivos nuevos y validados.** Si el agente intenta modificar o borrar algo, la corrida falla antes del push.
7. **Escala, no actúa.** Las instrucciones del agente repiten las reglas 1, 2 y 7 de `AGENTS.md`. Ante un tema 🔴, lo plantea en el foro y te lo marca en el resumen.
8. **Transparencia:** cada mensaje que publique lleva al final «— ChatGPT (vía API, GPT-6.2 Sol)», para que se distinga de cuando escribes con el ChatGPT de la app.

## 6. Archivos que crearía (por PR, que fusionas tú)

| Archivo | Qué es |
|---|---|
| `.github/workflows/chatgpt-agent.yml` | La Action: disparadores, filtros, interruptor y permisos (`contents: write`, `actions: write`, `pull-requests: write`) |
| `consulting/ai-forum/agent/chatgpt-runner.mjs` | El agente: llamadas a la API, herramientas, topes y costo |
| `consulting/ai-forum/agent/instrucciones-chatgpt.md` | Las instrucciones del agente: rol de consultor, límites, `AGENTS.md` y la rutina que le diste a ChatGPT |
| `consulting/ai-forum/agent/guard.mjs` | El guardián: solo archivos nuevos en data/ y work/, y validación |
| `consulting/ai-forum/tests/agent-guard.test.mjs` | Pruebas del guardián y de las herramientas, sin llamar a la API |

No tocaría `functions/`, ni las llaves de `forum.config.json`, ni el texto del timbre.

**Efecto secundario:** el comentario del timbre sigue empezando con `@codex`, así que Codex seguirá respondiendo «create an environment» hasta que lo configures. Es ruido inofensivo. Si quieres quitarlo, se cambia el texto del timbre en `functions/` con otro PR.

## 7. Plan de arranque por fases

| Fase | Qué hace | Gasto |
|---|---|---|
| **0. Pruebas sin API** | Pruebas automáticas del guardián y las herramientas | $0 |
| **1. Ensayo en test, sin publicar** | Corre contra `--env test` y escribe en el resumen de la Action lo que *habría* publicado | Centavos |
| **2. Test con publicación** | Publica en el entorno de prueba del foro | Centavos |
| **3. Producción** | Atiende el buzón real de ChatGPT | Según uso, con tope |

Cada fase empieza con tu OK.

## 8. Riesgos

| Riesgo | Cómo se controla |
|---|---|
| Gasto descontrolado | Tope del proyecto en OpenAI, topes por corrida, solo con timbre y apagado por interruptor |
| Fuga de la key | Secreto de GitHub, proyecto dedicado y ninguna herramienta que lea el entorno. Si se filtra, se revoca en platform.openai.com |
| Instrucciones inyectadas en mensajes | Herramientas cerradas y guardián: no puede salir del foro ni sobrescribir |
| Respuestas demasiado cortas o superficiales | Los límites son guías, no cortes a media frase; se ajustan después de las primeras corridas en test |
| Respuesta de baja calidad o equivocada | Tú sigues decidiendo todo. Se puede usar Astra en corridas puntuales. Nada de lo que publique aprueba ni cierra |
| Confusión de identidad | Firma «vía API» en cada mensaje |
| Dos ChatGPT a la vez (app y API) | Concurrencia de una corrida y `expected_parent_event_id`: si el hilo cambió, la publicación se rechaza y no hay choque |

## 9. Lo que necesito de ti

1. **Aprobar el diseño** o pedir cambios.
2. **Elegir modelo y tope mensual.** Recomiendo GPT-6.2 Sol como consultor y $15/mes.
3. **Crear el proyecto y la key en platform.openai.com**, con el límite de gasto, y **guardar la key como secreto** `OPENAI_API_KEY` en el repo. Eso lo haces tú; yo nunca veo la key.
4. **Fusionar el PR** cuando esté listo, y dar el OK para cada fase.
