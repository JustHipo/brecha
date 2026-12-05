# Ficha por skill: menos rojo falso en el stack

Escrito el 5-dic-2026 sobre `main` (`a90a6ec`, versión 0.2.4). Pedido de Juan, traído por la sesión «Empleo · Operación diaria»: una ficha por cada herramienta con nivel de confianza (cuánto la usó), proyectos y nombres relacionados, para que el calce deje de marcar rojo lo que Juan sí sabe pero el aviso nombra distinto.

**Estado:** plan v2 aprobado; en implementación de corrido (F1 a F4 y la parte técnica de F5 hechas el 5-dic-2026, ver §7). La v1 (fichas con listas de palabras adentro) la respondió Juan en el artifact «Plan ficha por skill» (https://claude.ai/artifact/5gWBtXxWXicn4fY7tVbCkD) el 5-dic; sus respuestas quedan guardadas ahí con los ids P1 a P7. La v2 nace de esas respuestas y de la conversación por chat del mismo día: Juan pidió relaciones con su propia seguridad (tablas cruzadas), dobles bien resueltos, una descripción de uso y una forma de escalar sin ajustes a mano. Juan aprobó ajustar el plan con fichas y relaciones el 5-dic. Decisiones FS-D1 en adelante.

## 1. Qué cambia para ti

- **Mi stack**, una página propia en la barra de Empleo, con una ficha por herramienta o práctica: nivel de uso, años, proyectos y una descripción de cómo la usaste.
- Los nombres que traen los avisos se guardan como **términos** y se relacionan con tus fichas en una tabla aparte. Cada relación tiene **tipo** (mismo, parecido o cubre) y **certeza**. Tu nivel en la skill y la certeza de la relación son cosas distintas y no se mezclan.
- **La IA propone y tú confirmas en lote**, ordenado por impacto («20 propuestas que arreglan el 28 % del rojo»). Cada término se decide una vez y vale para todos los avisos.
- En el aviso, el **color** dice si lo tienes (verde, ámbar si es parecido, rojo si falta) y una **marca** dice qué tan sólido es (producción, personal o estudio). Algo que estudiaste sale verde con la marca «estudio», no amarillo.
- Cada verde muestra **qué te respalda** («Tool calling: uPlanner, Brecha») y cada rojo trae **«Lo tengo con otro nombre»** y **«+ agregar evidencia»**.
- Lo que Brecha deduce sola (TypeScript implica Node.js, algo que solo está en Habilidades del CV) se marca **«deducida»** hasta que lo confirmes.

## 2. Qué hay hoy (leído en el código)

- **Perfil del calce** (servicio con IA, `services/ia`): `Perfil(herramientas: dict[str, float], anos_totales)` en la tabla `perfil`, columna JSONB (`infraestructura/postgres/tablas.py`). `GET` y `PUT /api/ia/perfil` (`entradas/api.py`, `PerfilEntrada`); al guardar se recalculan todos los avisos sin llamar al modelo (`RecalcularCalces`).
- **Dónde se edita:** Conexiones, sección «con-perfil» (`apps/consola/src/app/funciones/conexiones/conexiones.ts`). El núcleo y el MCP no ven este perfil.
- **Cómo calza** (`dominio/calce.py`): requisito obligatorio pesa 2 y deseable 1; con menos años cuenta proporcional. `normalizar()` quita tildes, mayúsculas y todo lo que va entre paréntesis, y aplica `ALIAS` (unas 20 entradas). `CUBRE` dice qué cubre a qué (PostgreSQL cubre SQL). Las brechas son textos sueltos.
- **Requisitos:** el `stack` de la postulación cuenta todo como obligatorio, una entrada por texto (`requisitos_del_stack`); el modelo agrega lo demás desde el texto del aviso (`PROMPT_AVISO`, máximo 25).
- **Embeddings:** Brecha ya tiene pgvector y embeddings de OpenAI, pero para avisos completos (Preguntar), no para skills.

## 3. Medición con tus avisos reales (5-dic-2026)

159 avisos ligados a una postulación (de 289 analizados), calce medio 53, **586 marcas rojas**:

| Tipo | Marcas | % | Ejemplos |
|---|---|---|---|
| Sinónimo claro de algo tuyo | 88 | 15 % | Function Calling, OpenAI API, Code review, ECS, Inglés C1 |
| Lo usas en Brecha y no está en tu perfil | 20 | 3 % | Embeddings, pgvector, Vitest, Tailwind |
| Pariente de algo tuyo | 68 | 12 % | Jest, Express, Cursor, RabbitMQ, SQL Server |
| Concepto o práctica | 42 | 7 % | Arquitectura hexagonal, DDD, SOLID |
| Brecha grande y real | 100 | 17 % | React 38, GCP 20, RAG 14, Next.js 10 |
| Otras reales | 268 | 46 % | Django, Go, Spring Boot, C#, Terraform |

**Escala:** son **332 nombres distintos** y **236 aparecen una sola vez**; los 50 más repetidos cubren solo el 44 % del rojo. Ajustar a mano nombre por nombre no termina nunca: el diseño tiene que aprender cada término una vez y pedir tu revisión solo donde la IA cree que se parece a algo tuyo.

Clasificación mía y aproximada; F6 la repite con el calce real antes y después.

## 4. Modelo

Tres tablas nuevas en el servicio con IA (Alembic `0007`), en vez de listas dentro del JSONB:

| Tabla | Campos | Quién la escribe |
|---|---|---|
| `ficha` | nombre, tipo (herramienta o práctica), nivel, años, proyectos (etiquetas), descripción, deducida (sí o no), historial | Solo tú (Claude propone) |
| `termino` | texto normalizado, apariciones, primera vez visto | Brecha, al analizar avisos |
| `relacion` | término, ficha, tipo (mismo, parecido, cubre), certeza 0 a 1, origen (regla, IA, tú), estado (propuesta, confirmada, descartada) | IA o reglas proponen; tú confirmas |

- **Tipos de relación:** **mismo** es otro nombre («Tool use» es tu «Tool calling») y cuenta completo; **parecido** es otra herramienta similar (Express y Fastify) y cuenta una parte (P2); **cubre** es que una incluye a la otra (PostgreSQL cubre SQL) y cuenta completo. Un término puede tener varias relaciones, cada una con su certeza.
- **Niveles:** producción (trabajo real), proyecto personal real, curso o universidad (P3 por si hace falta uno más). El nivel se **sugiere desde los proyectos** (usada en uPlanner sugiere producción) y tú lo confirmas: así no es solo autoevaluación.
- **Proyectos y descripción:** los proyectos van como etiquetas para filtrar y saber si fue algo real; la descripción, libre, sirve para justificar al postular y le da contexto a la IA. No hay un campo por proyecto.
- **Migración:** tus 57 herramientas con años pasan a fichas sin nivel (lo completas en Mi stack) y `ALIAS` y `CUBRE` pasan a relaciones confirmadas de origen «regla». Tus años no se pierden.
- **Validación:** nivel de una lista, años de 0 a 60, proyectos de tu lista (uno nuevo se confirma al crearlo), un término no puede ser «mismo» de dos fichas.

## 5. Cómo calza

1. **Grupos de alternativas** (FS-D5): un requisito puede ser un grupo «una de estas» («React o Angular», «AWS/GCP»). Cumple con la mejor que tengas y el detalle dice cuál («AWS/GCP: cumples con AWS; GCP no»). No se promedia: te castigaría por no saber la que no necesitas. «Python y Django» son dos requisitos aparte. Cuando «/» es ambiguo lo decide la IA al extraer, con el contexto del aviso; `CI/CD`, `Pub/Sub` y parecidos no se parten.
2. **Paréntesis** (FS-D6): «(deseable)», «(plus)» o «(preferido)» lo vuelven deseable; «AWS (ECS)» se prueba como «aws (ecs)», «ecs» y «aws».
3. **Buscar** el término en tus fichas por nombre y por relaciones confirmadas.
4. **Pesar:** mismo y cubre cuentan completo, parecido una parte (P2), y el nivel pondera suave (P1). Menos años sigue contando proporcional.
5. **Mostrar:** verde (tienes, con la marca de nivel y lo que te respalda), ámbar (parecido: «Express: tienes Fastify»), rojo (falta), y aparte «menos años».

## 6. Cómo escala: el diccionario que aprende

- **Al analizar un aviso**, la IA ya lee su texto. En la misma llamada recibe la lista de tus fichas y, por cada requisito, propone relación, tipo y certeza. No hay llamada extra por aviso.
- **Términos nuevos de avisos ya analizados:** una pasada en lote solo con los términos que aún no tienen decisión (hoy unos 332), con tu llave (P5).
- **Se aplica sola** solo una relación «mismo» con certeza 0,9 o más, igual que las señales seguras de correo (D27): queda en el historial y te aviso por chat para que la reviertas. **Nunca sola:** crear una ficha, cambiar nivel o años.
- **Cola de revisión** en Mi stack, ordenada por cuántas marcas rojas arregla cada propuesta; aceptas, corriges el tipo o descartas de a varias.
- **Embeddings** (pgvector) quedan para después, solo para proponer candidatos si el diccionario crece. Solos no sirven: miden relación y no equivalencia (React y Vue quedan cerca).
- **Wikidata** podría sembrar alias de tecnología (P6). ESCO no sirve para tecnología y Lightcast tiene una licencia personal.

## 7. Fases

### F1: Calce más fino, sin ficha
**Estado**: ✅ Implementado el 5-dic-2026 en la rama `ficha-skills`; falta el checkpoint de Juan
- Grupos de alternativas en `Requisito`, lectura de paréntesis y marcas de deseable, prompt que separa «o» de «y», alias comunes nuevos (Function calling, Code review, Inglés C1, Amazon ECS…).
- **Hecho cuando:** las pruebas unitarias pasan y, recalculando tu base, `SQL/NoSQL`, `React o Angular`, `ECS` e `Inglés C1` calzan como deben. Sin cambio de pantallas.

**Archivos modificados**:
| Archivo | Cambio |
|---|---|
| `services/ia/src/ia/dominio/calce.py` | `opciones()` (alternativas con «/», « o », « or », «|»; paréntesis por dentro y por fuera; inglés con nivel), `UNIDOS` (CI/CD, Pub/Sub, PL/SQL…), marcas de deseable, unos 50 sinónimos comunes en `ALIAS` y coberturas nuevas en `CUBRE` (cloud, ORM, migraciones, bases de datos, autenticación, inteligencia artificial) |
| `services/ia/src/ia/infraestructura/openai_modelo.py` | `PROMPT_AVISO`: alternativas en un solo requisito con « o »; si pide las dos, requisitos separados |
| `services/ia/tests/test_calce.py` | 10 pruebas nuevas con los casos medidos |

**Medición** (5-dic, tu base real recalculada fuera de la app instalada, sin escribir en ella): 102 avisos ligados con calce; marcas rojas de 586 a 533 (−53, 9 %) y calce medio de 53,0 a 57,0. Salieron Cloud, Code review, APIs de LLM, OpenAI API, IA, Monitoreo, ORM, Colas, ECS, Inglés C1, Function calling, React o Angular, SQL/NoSQL, AWS/Azure (plus), entre otras. Siguen rojas React 38, GCP 20, RAG 14, Next.js 10, Azure 9 y MongoDB 7. Lo propio de Juan (Coding agéntico → Claude Code, Cursor, Jest, Express…) espera las fichas y relaciones de F2 a F5.

**Problemas encontrados:** al partir por «/», «PL/SQL» calzaba con PostgreSQL por «sql» (verde falso). Las pruebas con base de datos no corren en local porque Docker está apagado.
**Soluciones aplicadas:** «PL/SQL», «PL/pgSQL» y «AS/400» van en `UNIDOS`, con prueba; las pruebas con base de datos las corre el CI.

### F2: Fichas, términos y relaciones
**Estado**: ✅ Implementado el 5-dic-2026 en la rama `ficha-skills` (de corrido, por pedido de Juan: sin checkpoint entre fases)
- Tablas y Alembic `0007`, migración de tus años y de `ALIAS` y `CUBRE`, API de fichas y relaciones con validación, calce con tipos y nivel, brechas con tipo, respaldo y marca «deducida».
- **Hecho cuando:** tu perfil migrado da el mismo calce que hoy antes de cargar nada, y una relación confirmada cambia el calce de todos los avisos que la piden.

**Archivos modificados**:
| Archivo | Cambio |
|---|---|
| `services/ia/alembic/versions/20261205_0007_ficha_por_skill.py` | Tablas `ficha`, `termino` y `relacion` (única por término y ficha), `aviso.detalle`; copia `perfil.herramientas` a fichas; con `downgrade` |
| `services/ia/src/ia/dominio/calce.py` | `Ficha`, `Relacion`, `Coincidencia`, `DetalleDeRequisito`; `Perfil.mejor()` elige entre ficha propia, relaciones confirmadas, `CUBRE` y semilla; pesos de nivel y parecido (FS-D15, FS-D16) |
| `services/ia/src/ia/infraestructura/postgres/stack.py` | Repositorio de fichas, relaciones y términos |
| `services/ia/src/ia/infraestructura/postgres/avisos.py`, `tablas.py` | El perfil se arma desde las fichas; el calce guarda el detalle por requisito y la cita (S2) |
| `services/ia/src/ia/entradas/api.py`, `servicios.py` | `/api/ia/stack`: fichas, años totales, relaciones (propuesta de la IA, se aplica sola solo «mismo» ≥ 0,9), decidir en lote, aplicadas solas, términos en rojo, clasificar con estimado |
| `services/ia/tests/test_stack.py`, `test_api_stack.py` | Dominio, caso de uso y API |

**Problemas encontrados:** la validación del servicio responde 400 (no 422); un proyecto «   » pasaba `min_length`.
**Soluciones aplicadas:** pruebas con 400 como el resto de la API; patrón `\S` en cada proyecto.

### F3: Diccionario que aprende
**Estado**: ✅ Implementado el 5-dic-2026
- Propuestas de la IA para los términos nuevos, pasada en lote para los términos viejos con estimado previo, aplicación automática con certeza alta y aviso, cola ordenada por impacto, semilla de Wikidata.
- **Hecho cuando:** sobre tus 289 avisos, cada término nuevo tiene propuesta o queda como falta real, y ninguna ficha ni nivel cambia sin tu sí. *(Sobre tus datos reales se mide en F6, después de tu sí al costo.)*

**Archivos modificados**:
| Archivo | Cambio |
|---|---|
| `services/ia/src/ia/aplicacion/casos/stack.py` | `ClasificarTerminos`: lotes de 60, automático solo si hay 40 o menos pendientes, si no estima tokens y US$ primero |
| `services/ia/src/ia/infraestructura/openai_modelo.py` | `PROMPT_TERMINOS` y `clasificar_terminos` (mismo, cubre, parecido o ninguna, con certeza); el análisis del aviso pide la cita |
| `services/ia/scripts/semilla_wikidata.py` | Genera la semilla desde Wikidata (CC0) con reintentos y `EXCLUIDOS` revisados a mano |
| `services/ia/src/ia/dominio/semilla_wikidata.py` | 121 alias curados (de 161): MS SQL → Microsoft SQL Server, RoR → Ruby on Rails, sklearn → scikit-learn… |
| `services/ia/tests/test_calce.py` | La semilla calza como «mismo» de origen Wikidata, no trae los alias malos y React y Vue siguen separados |

**Problemas encontrados:** Wikidata respondió 429 (límite por minuto); 40 de sus alias eran verdes falsos (Bashkir → Bash, Azul → Azure, Twitter Snowflake → Snowflake, Microsoft Java → C#, Sora → OpenAI, framework Java → Mocha…); un JSON de datos habría quedado fuera del ejecutable de PyInstaller.
**Soluciones aplicadas:** reintentos con espera y 1,2 s entre pedidos; lista `EXCLUIDOS` en el script (así sobreviven a una regeneración); la semilla es un módulo de Python, que PyInstaller ya incluye con `collect_submodules("ia")`.

### F4: Consola
**Estado**: ✅ Implementado el 5-dic-2026
- Página **Mi stack** (fichas con nivel sugerido, proyectos, descripción, cola de revisión), aviso con colores, marca de nivel, respaldo, «Lo tengo con otro nombre» y «+ agregar evidencia».
- **Hecho cuando:** revisas la cola y desde un aviso conviertes una brecha falsa en relación con dos clics. Probado con Playwright y axe.

**Archivos modificados**:
| Archivo | Cambio |
|---|---|
| `apps/consola/src/app/funciones/stack/` | `mi-stack.ts` (fichas, por revisar con lote y cambio de tipo, aplicadas solas con Revertir, lo que más sale en rojo con «Revisar con IA…» que estima antes de gastar, confirmadas), `mi-stack.store.ts`, `relacionar.ts`, `piezas.ts` (marca de nivel), `reglas.ts` (nivel sugerido S5) |
| `apps/consola/src/app/funciones/avisos/aviso.ts`, `requisito.ts` | Requisitos en Cumples / A medias / Por cubrir con ficha, tipo y origen, nivel, años, proyectos, «deducida», cita, «Lo tengo con otro nombre», «Agregar a mi stack» y «+ agregar evidencia» |
| `apps/consola/src/app/compartido/piezas.ts` | La lista de herramientas (tarjetas y ficha de postulación) entiende «parecido» y el detalle nuevo |
| `apps/consola/src/app/funciones/conexiones/conexiones.ts` | La sección de perfil queda como enlace a Mi stack |
| `apps/consola/src/app/app.routes.ts`, `marco/marco.ts`, `nucleo/api/ia.service.ts`, `public/i18n/*.json` | Ruta `/mi-stack`, entrada en la barra de Empleo, cliente de la API y textos en español e inglés |
| `apps/consola/e2e/mi-stack.spec.ts` | Mi stack y el aviso con axe, servicio con IA simulado |

**Prueba real** (Brecha de prueba: núcleo 4310, IA 4410 y consola 4210 sobre la base de pruebas, llavero vacío para no tocar tu llave): 4 avisos ficticios y 6 fichas por la API; en la consola se aplicó un nivel sugerido, se confirmó una propuesta, y desde el aviso «Function calling» pasó de Por cubrir a Cumples con Claude Code (4 avisos recalculados).

**Problemas encontrados:** la lista de términos en rojo mostraba el término normalizado («coding agentico») y marcaba «con relación» cuando solo había una propuesta; una prueba e2e del tablero fallaba en local; una prueba del núcleo (arriendos) fallaba en el CI del PR.
**Soluciones aplicadas:** el texto sale de los avisos y la API dice `propuestaPendiente` y `descartada` por separado; el `dist` del núcleo en el worktree era del 24-nov (recompilado, 31 e2e en verde); la prueba de arriendos agendaba una visita fija el 1-dic-2026, ya pasada: ahora la agenda una semana adelante.

### F5: MCP y carga contigo
**Estado**: 🔄 La parte técnica está hecha (5-dic-2026). Falta «cargar contigo»: necesita a Juan, porque Claude solo propone y no escribe experiencia (FS-D7)
- MCP `ver_mi_stack` y `proponer_relacion` (propone; solo aplica sola «mismo» con certeza alta). El núcleo hoy no habla con este perfil: se agrega un puerto hacia el servicio con IA.
- Cargar contigo, una por una: niveles y proyectos de tus fichas, las herramientas de Brecha (Vitest, Playwright, pgvector, Tailwind, pytest, Zod) y las prácticas (arquitectura hexagonal, DDD) donde de verdad las aplicaste.
- **Hecho cuando:** tus fichas tienen nivel y proyectos confirmados por ti y Claude puede proponer sin escribir experiencia.

**Archivos modificados**:
| Archivo | Cambio |
|---|---|
| `services/nucleo/src/stack/aplicacion/puertos.ts`, `casos-de-stack.ts`, `errores.ts` | Puerto `ServicioDeStack` hacia el servicio con IA y los casos `verMiStack` y `proponerRelacion` (la ficha debe existir; valida término, tipo, certeza y motivo) |
| `services/nucleo/src/stack/infraestructura/stack-http.ts` | Adaptador HTTP a `/api/ia/stack…` con el token `servicio` del núcleo; pasa los errores con código y el resto es `IA_NO_DISPONIBLE` |
| `services/nucleo/src/stack/infraestructura/mcp-stack.ts` | Herramientas `ver_mi_stack` y `proponer_relacion` e instrucciones del servidor («nunca inventes experiencia») |
| `servidor-mcp.ts`, `mcp.controller.ts`, `app.module.ts` | Registro de las herramientas (65 en total) y composición |
| `compartido/infraestructura/config.ts`, `acceso/almacen-de-tokens.ts`, `compartido/dominio/error-de-dominio.ts`, `filtro-de-errores.ts` | `iaUrl` (de `IA_URL` o `IA_PUERTO`, por defecto 4400), `fijo(tipo)` para leer el token de servicio y el código `IA_NO_DISPONIBLE` (503) |
| `services/ia/src/ia/aplicacion/casos/stack.py` | El texto de un término que es alternativa dentro de un requisito sale como lo escribió el aviso («ECS» en «AWS (ECS)»), no como clave |
| Pruebas | `casos-de-stack.spec.ts`, `stack-http.spec.ts`, `mcp-stack.spec.ts` (servicio con IA simulado que verifica el token), lista de herramientas en `mcp.spec.ts`, `test_stack.py` |

**Prueba real** (Brecha de prueba: núcleo 4310 y IA 4410 sobre la base de pruebas, token MCP de la instancia de prueba): `tools/list` da 65 herramientas; `ver_mi_stack` trae 6 fichas, Angular sin nivel, 2 propuestas, 1 aplicada sola y los términos en rojo sin relación; `proponer_relacion` dejó «Agentes de código IA → Claude Code» por revisar (certeza 0,8), aplicó sola «AI Coding Tools» (mismo, 0,95), no pisó «NestJS» ya confirmada, rechazó la ficha inexistente «Jest» con la lista de fichas y el SDK rechazó tipo y certeza inválidos. En la consola, Mi stack mostró la propuesta en «Por revisar» y la aplicada en «Aplicadas solas».

**Problemas encontrados:** en la lista de términos en rojo, las alternativas de un requisito salían como clave («ecs», «aws»).
**Soluciones aplicadas:** se toma el trozo del requisito con esa clave, como lo escribió el aviso.

### F6: Medición, build e instalación
**Estado**: 🔄 Medición hecha y 0.2.5 instalada en el Mac (5-dic-2026); la Release espera el merge a `main` con tu sí (P-BRECHA-GIT)
- Script local (tus datos no entran al repo, ADR 0008) que repite la tabla de la sección 3 antes y después. Versión 0.2.5, build firmada, instalación en el Mac con respaldo, Release.
- **Hecho cuando:** el rojo falso baja y React, GCP y RAG siguen rojos.

**Archivos modificados**:
| Archivo | Cambio |
|---|---|
| `services/ia/scripts/medir_calce.py` | Mide el rojo con lo que exporta la API (perfil, avisos y requisitos) en una carpeta fuera del repo; con `--fichas` usa también tus fichas y relaciones confirmadas. Dice si React, GCP y RAG siguen rojos |
| `apps/escritorio/package.json` | Versión 0.2.5 |
| `services/ia/src/ia/aplicacion/casos/avisos.py`, `entradas/servicio.py` | Al migrar, si hay calces guardados por una versión anterior (sin detalle por requisito), se rehacen con el código nuevo, sin llamar al modelo |

**Instalación** (5-dic, 14:12): respaldo previo en `datos/privado/respaldos/app-mac-20261205-1349` (app 0.2.4, instancia y PostgreSQL). La 0.2.5 firmada con «Brecha local» migró la base (0007: tus 57 herramientas pasaron a fichas sin nivel) y rehízo el calce de 289 avisos al arrancar. Por MCP: 65 herramientas y `ver_mi_stack` con 705 marcas rojas entre todos los avisos analizados; las que más salen: React 92, Google Cloud Platform 39, RAG 32, Next.js 26 y MongoDB 22.

**Problemas encontrados:** la primera build instalada no rehacía los calces: hasta cambiar algo en Mi stack, los avisos seguían con el calce de la 0.2.4 y la lista de rojos salía vacía. Al armar la app, macOS pide permiso para firmar con la llave «Brecha local» y, al instalar, para que la app lea sus claves del keychain.
**Soluciones aplicadas:** el servicio con IA rehace los calces viejos al migrar (con prueba) y se volvió a armar e instalar. Los permisos del keychain son de Brecha y de su certificado; se pueden permitir siempre.

**Medición** (5-dic, la misma exportación de tu base que en F1, sin escribir en ella; todavía sin tus fichas ni relaciones): 102 avisos; marcas rojas de 586 a 525 (−61, 10 %), 8 en ámbar (menos años) y calce medio de 53,0 a 57,0. Siguen rojas React 38, GCP 20 y RAG 14, como debe ser. La semilla de Wikidata no cambió ninguno de tus avisos: sus alias son variantes de nombres que tus avisos ya escriben igual. Lo que queda de rojo falso (Express 4, Cursor 4, Arquitectura hexagonal 4, Integraciones 4, Coding agéntico…) baja cuando cargues tus fichas y confirmes relaciones en Mi stack, o con la pasada en lote, que pide estimar el costo y tu sí antes (FS-D19).

### F7: Dominio de cada ficha (FS-D24)
**Estado**: ✅ Completado (rama `ficha-dominio` desde `main`, con checkpoint de Juan por fase)
- F7.1 servicio con IA: columna `dominio` (migración 0008), API de fichas (crear y editar, validado), `dominios` en `GET /api/ia/stack` y el dominio en el detalle del aviso. ✅
- F7.2 consola: selector en la ficha de Mi stack (con columna «Dominio» en la tabla) y el dominio junto a la marca de nivel en el aviso. «Usar sugerido» y editar no lo borran. ✅
- F7.3 MCP: `ver_mi_stack` con el dominio de cada ficha y la lista `sinDominio`; las instrucciones explican que es informativo. ✅

**Archivos modificados (F7.1)**:
| Archivo | Cambio |
|---|---|
| `services/ia/src/ia/dominio/calce.py` | `DOMINIOS`; `dominio` en `Ficha`, `Coincidencia` y `DetalleDeRequisito` (no entra en `valor()`) |
| `services/ia/alembic/versions/20261205_0008_dominio_de_ficha.py`, `infraestructura/postgres/tablas.py`, `stack.py`, `avisos.py` | Columna nueva y su lectura y escritura, también en el detalle guardado |
| `services/ia/src/ia/entradas/api.py` | `dominio` en `FichaEntrada` y en la vista; `dominios` en `GET /api/ia/stack` |
| `services/ia/tests/test_api_stack.py` | Prueba: se guarda, sale en el detalle, no cambia el calce y «experto» da 400 |

**Archivos modificados (F7.2)**:
| Archivo | Cambio |
|---|---|
| `apps/consola/src/app/nucleo/api/ia.service.ts` | Tipo `DominioFicha`; `dominio` en `FichaEntrada` y en `DetalleRequisito`; `dominios` en `MiStack` |
| `apps/consola/src/app/funciones/stack/reglas.ts`, `mi-stack.ts` | `DOMINIOS`; columna «Dominio» en la tabla y selector con ayuda en el formulario; editar y «Usar sugerido» lo conservan |
| `apps/consola/src/app/funciones/avisos/requisito.ts` | «dominio Avanzado» junto a la marca de nivel, si la ficha lo tiene |
| `apps/consola/public/i18n/es.json`, `en.json` | Textos del dominio (`miStack.dominio*`, `avisos.dominio`) |
| `apps/consola/src/app/funciones/stack/mi-stack.store.spec.ts`, `e2e/mi-stack.spec.ts` | Fixtures con dominio; e2e: elegirlo, que «Usar sugerido» no lo borre y verlo en el aviso |

**Archivos modificados (F7.3)**:
| Archivo | Cambio |
|---|---|
| `services/nucleo/src/stack/aplicacion/puertos.ts`, `casos-de-stack.ts` | `dominio` en `FichaDeStack`; `ver_mi_stack` lo devuelve por ficha y agrega `sinDominio` |
| `services/nucleo/src/stack/infraestructura/mcp-stack.ts` | Instrucciones y descripción de `ver_mi_stack` con el dominio |
| `services/nucleo/src/stack/aplicacion/casos-de-stack.spec.ts`, `infraestructura/mcp-stack.spec.ts` | Pruebas del dominio y de `sinDominio`, también por MCP |

### F8: Mi stack editable por MCP (FS-D25)
**Estado**: ✅ Completado (misma rama `ficha-dominio` y mismo PR que F7, a pedido de Juan; de corrido, con pruebas entre fases)
- F8.1 servicio con IA: historial `ia.cambio_ficha` (migración 0009), lote de fichas (todo o nada, un recálculo), lista de cambios y revertir por id o por lote. ✅
- F8.2 núcleo y MCP: `crear_fichas`, `editar_fichas` (una o varias, parcial, también el dominio), `quitar_ficha`, `ver_cambios_de_stack` y `revertir_cambios_de_stack`, siempre con origen ia y motivo; `ver_mi_stack` suma `cambiosRecientes` (lo que una IA escribió en los últimos 30 días y sigue sin revertir). Las instrucciones del servidor piden el sí de la persona y mostrarle la lista antes de tocar varias fichas. ✅
- F8.3 consola: «Cambios hechos por la IA» en Mi stack (últimos 30 días, agrupados por lote con su motivo y qué campo pasó de qué a qué), con Revertir por cambio o «Revertir los N» por lote; si la persona cambió la ficha después, avisa y no la pisa. ✅

**Archivos modificados (F8.1)**:
| Archivo | Cambio |
|---|---|
| `services/ia/alembic/versions/20261205_0009_cambios_de_ficha.py`, `infraestructura/postgres/tablas.py` | Tabla `ia.cambio_ficha`: acción, origen, ficha, antes y después (con las relaciones si se quitó), motivo, lote, revertido |
| `services/ia/src/ia/infraestructura/postgres/stack.py` | Crear, editar y quitar anotan el cambio en la misma transacción; `aplicar_lote`; `cambios`; `revertir` con conflictos |
| `services/ia/src/ia/entradas/api.py` | `origen` y `motivo` en fichas; `POST /fichas/lote`, `GET /cambios`, `POST /cambios/revertir` |
| `services/ia/tests/test_api_stack.py` | Motivo obligatorio para la IA, historial, lote atómico y parcial, conflicto al revertir, quitar y revertir con relaciones |

**Archivos modificados (F8.2)**:
| Archivo | Cambio |
|---|---|
| `services/nucleo/src/stack/aplicacion/puertos.ts`, `casos-de-stack.ts` | Lote, quitar, cambios y revertir en el puerto; casos con motivo obligatorio, límites, búsqueda por nombre y la lista de fichas si una no existe |
| `services/nucleo/src/stack/infraestructura/stack-http.ts` | Rutas nuevas (también DELETE) y `FICHA_REPETIDA` del servicio con IA pasa como `YA_EXISTE` |
| `services/nucleo/src/stack/infraestructura/mcp-stack.ts` | Las 5 herramientas y las instrucciones: solo lo pedido o aprobado, lista antes de tocar varias |
| `services/nucleo/src/stack/**/*.spec.ts`, `postulaciones/infraestructura/mcp/mcp.spec.ts` | Casos, MCP contra un servicio simulado y la lista de herramientas (70) |

**Prueba real** (Brecha de prueba: núcleo 4310 e IA 4410 sobre la base de pruebas, 4 avisos y 6 fichas ficticias): 70 herramientas. Por MCP, sin motivo se rechaza; un lote de dominios editó 3 fichas y dejó Python en «sin cambios», sin mover ningún calce; crear con un nombre repetido dio `YA_EXISTE` sin crear nada; «Go» se creó; una ficha inexistente devolvió la lista; quitar Fastify se llevó su relación. La persona cambió Angular desde la consola y, al revertir el lote, NestJS y PostgreSQL volvieron y Angular quedó en conflicto, sin pisarse; revertir la baja devolvió Fastify con su relación «express». 16 de 16 comprobaciones.

**Archivos modificados (F8.3)**:
| Archivo | Cambio |
|---|---|
| `apps/consola/src/app/nucleo/api/ia.service.ts` | `CambioFicha`, `Revertidos`; `cambiosDeFichas` y `revertirCambios` |
| `apps/consola/src/app/funciones/stack/mi-stack.store.ts`, `mi-stack.ts` | Carga los cambios de la IA de los últimos 30 días; sección por lote con Revertir y avisos de lo revertido y de los conflictos |
| `apps/consola/public/i18n/es.json`, `en.json` | Textos `miStack.cambios.*` |
| `apps/consola/src/app/funciones/stack/mi-stack.store.spec.ts`, `e2e/mi-stack.spec.ts` | Carga, filtro de días y revertir; e2e con lote de dos, revertir uno por uno y axe |

**Validación en la consola** (Brecha de prueba, 4210): la IA editó por MCP 3 fichas con su motivo; Mi stack las mostró como un lote («dominio: — → Avanzado», «proyectos: Proyecto propio → Proyecto propio, Brecha»), «Revertir los 3» las dejó como estaban («3 cambios revertidos: 4 avisos recalcularon su calce»), y revertir la edición de Angular, que la persona había cambiado después, avisó del conflicto sin pisarla. Las pruebas encontraron dos textos pegados para lector de pantalla («pasó aAvanzado», «CREÓGo»), ya corregidos.

Cada fase cierra con checkpoint. Rama `ficha-skills` desde `main`, PR hacia `main`; merge solo con CI verde y tu sí (P-BRECHA-GIT).

## 8. Decisiones

| ID | Decisión | Autor |
|---|---|---|
| FS-D1 | Una ficha por skill con nivel de uso, proyectos y nombres relacionados | Juan (5-dic, vía Empleo) |
| FS-D2 | Mismo y cubre cuentan completo; parecido cuenta una parte | Juan + Claude (cuánto: P2) |
| FS-D3 | Relaciones en una tabla aparte con tipo y certeza propia, separadas del nivel de la ficha; migración Alembic 0007 (reemplaza «misma columna JSONB» de la v1) | Juan (tablas cruzadas) + Claude (diseño) |
| FS-D4 | `ALIAS` y `CUBRE` pasan a relaciones de origen «regla»; tus relaciones van encima | Propuesta de Empleo + Claude |
| FS-D5 | Requisitos dobles como grupo de alternativas: cuenta la mejor, sin promedio; «y» son requisitos aparte | Juan (planteó) + Claude (rebatió el promedio) |
| FS-D6 | Los paréntesis se leen: marcas de deseable y variantes como AWS (ECS) | Claude |
| FS-D7 | Nada de experiencia sin tu sí; Claude propone. Se aplica sola solo «mismo» con certeza 0,9 o más, con aviso e historial | Juan (P6) + Claude (límite) |
| FS-D8 | F1 va primero y sola | Claude |
| FS-D9 | Mi stack es una página propia en la barra de Empleo | Juan (P3) |
| FS-D10 | Color dice si lo tienes; una marca aparte dice el nivel | Juan (planteó el problema) + Claude |
| FS-D11 | Proyectos como etiquetas más una descripción libre | Juan + Claude |
| FS-D12 | La IA clasifica en el mismo análisis del aviso; diccionario que aprende; cola por impacto. Embeddings después | Claude, con la búsqueda del 5-dic |
| FS-D13 | Entran S1 (respaldo en cada calce), S4 (deducidas aparte) y S5 (nivel sugerido desde proyectos) | Juan (aprobó el ajuste) |
| FS-D14 | Ninguna mejora anotada (M1 a M7) entra en esta ronda | Juan (P7) |

## 9. Otras mejoras

Las mejoras anotadas (M1 a M7) y las sugeridas por la búsqueda (S1 a S8) están explicadas en el artifact. Resumen: después de este plan, la que más vale es **M1 Panorama** (qué piden tus avisos y qué brechas reales se repiten); S2 (ver la frase del aviso) y S3 (excluir un requisito) quedan como pregunta P4.

## 10. Sinónimos detectados por la sesión de Empleo (datos para F5)

Para confirmar uno por uno, no se cargan solos: Function calling, Tool use → Tool calling · Coding agéntico, AI Coding Tools, Desarrollo asistido por IA, Agentes de código IA → Claude Code · Flujos agénticos, Orquestación multiagente, Skills de agentes → Agentes de IA · OpenAI API, Anthropic API, APIs de LLM, Integración con LLMs → OpenAI, Claude · Code review, Pull requests → Revisión de código · Pruebas, Testing unitario, Pruebas automatizadas → Testing · API REST, Desarrollo de APIs, Integraciones con terceros, Web Services → REST, APIs REST, Webhooks · Monitoreo, Logs y métricas, Logging estructurado → Grafana, Loki · Migraciones → Prisma · Permisos, Control de acceso → Autenticación · Colas, Mensajería → BullMQ · ECS, Amazon ECS, Cloud, Despliegue → AWS (ECS), Docker · Inglés C1, Inglés B2+ → Inglés · LangChain.js → LangChain · Composition API → Vue 3 · Pydantic → FastAPI.

## 11. Respuestas de Juan a la v2 (5-dic-2026, en el artifact, ids v2-P1 a v2-P6)

| ID | Decisión | Autor |
|---|---|---|
| FS-D15 | Pesos del nivel: producción 1, proyecto personal 0,8, curso o universidad 0,5 | Juan (v2-P1) |
| FS-D16 | Un «parecido» vale la mitad | Juan (v2-P2) |
| FS-D17 | Tres niveles bastan | Juan (v2-P3) |
| FS-D18 | Entra S2 (ver la frase del aviso de donde salió el requisito, en F2 y F4); S3 no entra | Juan (v2-P4) |
| FS-D19 | Pasada en lote con su llave para los términos de avisos ya analizados, midiendo el costo y avisando antes de correrla | Juan (v2-P5) |
| FS-D20 | Se siembran alias desde Wikidata en F3 (yo recomendaba que no; queda sí) | Juan (v2-P6) |
| FS-D21 | La clasificación de términos es una llamada aparte y en lote (60 por llamada), no parte del análisis del aviso: así se estima y se avisa el costo antes (FS-D19) y un aviso no paga por términos ya vistos. Reemplaza la primera mitad de FS-D12 | Claude (5-dic, en F3) |
| FS-D22 | `ALIAS` y `CUBRE` siguen en el código como reglas base (origen «regla») y no se copian a la base: así una versión nueva los mejora sin migrar datos. Ajusta FS-D4 | Claude (5-dic, en F2) |
| FS-D23 | La semilla de Wikidata se cura a mano (`EXCLUIDOS`) y vive como módulo de Python | Claude (5-dic, en F3) |
| FS-D24 | Cada ficha tiene además un **dominio** opcional (básico, intermedio o avanzado) que escribe la persona a mano. Es informativo: no pesa en el calce y los pesos de FS-D15 siguen iguales. Complementa FS-D17: los tres niveles de uso se mantienen. La IA lo lee para preparar postulaciones, pero no lo escribe (FS-D7) | Juan (5-dic, vía la sesión «Brecha · revisión de Mi stack») |
| FS-D25 | Ajusta FS-D7: una IA conectada por MCP **puede escribir** fichas (crear, editar, también en lote, y quitar), pero solo lo que la persona pidió o aprobó en la conversación. Cada cambio guarda origen, motivo (obligatorio si es de la IA) y cómo estaba antes, y se revierte desde Mi stack; revertir no pisa lo que la persona cambió después | Juan (5-dic, vía la sesión «Nuevo MCP Brecha: acciones del stack»: «tu decisión pide tu sí, no prohíbe que la IA escriba») + Claude (historial y conflictos) |

Juan dio «Continuar» al checkpoint del plan v2 el 5-dic: se arranca F1.
