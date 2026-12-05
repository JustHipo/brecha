"""Calce de un aviso con el perfil (F2-10). Lo calcula el código, nunca el modelo (IAAPP-008).

Fórmula fija:
- Cada requisito pesa 2 si es obligatorio y 1 si es deseable.
- Un requisito que la persona tiene suma su peso completo; si pide más años de los que tiene,
  suma en proporción (años que tiene / años pedidos).
- Calce = suma obtenida / suma posible, de 0 a 100 redondeado. Sin requisitos no hay calce.
- Brechas: primero los obligatorios que no tiene, después los deseables
  y al final los que tiene con menos años.
- Un requisito con alternativas («React o Angular», «AWS/GCP») se cumple con la mejor que tenga;
  no se promedia (ficha-skills.md, FS-D5). Lo que va entre paréntesis también se prueba:
  «AWS (ECS)» calza con «ECS» y con «AWS», y «(deseable)» o «(plus)» lo vuelven deseable (FS-D6).
"""

import re
from dataclasses import dataclass

from ia.dominio.aviso import sin_tildes

PESO_OBLIGATORIO = 2.0
PESO_DESEABLE = 1.0

ALIAS = {
    "node": "node.js",
    "nodejs": "node.js",
    "node js": "node.js",
    "js": "javascript",
    "ts": "typescript",
    "postgres": "postgresql",
    "psql": "postgresql",
    "k8s": "kubernetes",
    "nest": "nestjs",
    "nest.js": "nestjs",
    "react.js": "react",
    "reactjs": "react",
    "angularjs": "angular",
    "golang": "go",
    "gcp": "google cloud",
    "amazon web services": "aws",
    "ci cd": "ci/cd",
    "cicd": "ci/cd",
    "llm": "llms",
    "vue 3": "vue",
    "vue.js": "vue",
    "vuejs": "vue",
    "argocd": "argo cd",
    "nuxt.js": "nuxt",
    "nuxtjs": "nuxt",
    "english": "ingles",
    # Sinónimos que valen para cualquiera (ficha-skills.md, F1). Los de cada persona van en su ficha (F2).
    "function calling": "tool calling",
    "tool use": "tool calling",
    "code review": "revision de codigo",
    "code reviews": "revision de codigo",
    "revisiones de codigo": "revision de codigo",
    "pruebas": "testing",
    "unit testing": "pruebas unitarias",
    "testing unitario": "pruebas unitarias",
    "tests unitarios": "pruebas unitarias",
    "api rest": "rest",
    "apis rest": "rest",
    "rest api": "rest",
    "rest apis": "rest",
    "restful": "rest",
    "openai api": "openai",
    "api de openai": "openai",
    "langchain.js": "langchain",
    "langchainjs": "langchain",
    "amazon ecs": "ecs",
    "aws ecs": "ecs",
    "google cloud platform": "google cloud",
    "microsoft azure": "azure",
    "mongo": "mongodb",
    "express.js": "express",
    "expressjs": "express",
    "nextjs": "next.js",
    "next js": "next.js",
    "tailwind css": "tailwind",
    "tailwindcss": "tailwind",
    "springboot": "spring boot",
    "c sharp": "c#",
    ".net core": ".net",
    "dotnet": ".net",
    "monitoreo": "observabilidad",
    "monitoring": "observabilidad",
    "logs y metricas": "observabilidad",
    "colas": "colas de mensajes",
    "mensajeria": "colas de mensajes",
    "message queues": "colas de mensajes",
    "nube": "cloud",
    "computacion en la nube": "cloud",
    "cloud computing": "cloud",
    "containers": "contenedores",
    "bases de datos sql": "sql",
    "bases de datos nosql": "nosql",
    "apis de llm": "llms",
    "integracion con llms": "llms",
    "modelos de lenguaje": "llms",
    "ia": "inteligencia artificial",
    "ai": "inteligencia artificial",
    "agentes": "agentes de ia",
    "agentes ia": "agentes de ia",
    "ai agents": "agentes de ia",
}

# «Inglés C1», «Inglés B2+» o «inglés avanzado» piden inglés: el nivel lo resuelve el perfil (perfil.py).
_IDIOMA_CON_NIVEL = re.compile(
    r"^(ingles|english)\s*(\(?\s*(a1|a2|b1|b2|c1|c2)\+?\s*\)?|avanzado|intermedio|fluido|nativo|conversacional)$"
)


def normalizar(herramienta: str) -> str:
    t = sin_tildes(herramienta).lower().strip()
    t = re.sub(r"\s*\(.*?\)\s*", " ", t).strip()
    t = re.sub(r"[\s_-]+", " ", t)
    return ALIAS.get(t, t)


def _limpiar(texto: str) -> str:
    t = re.sub(r"[\s_-]+", " ", sin_tildes(texto).lower()).strip()
    if _IDIOMA_CON_NIVEL.match(t):
        return "ingles"
    return ALIAS.get(t, t)


# Marcas entre paréntesis que vuelven deseable un requisito.
_MARCAS_DESEABLE = re.compile(r"\(\s*(deseable|plus|preferid[oa]|valorable|opcional|nice to have)\s*\)", re.I)
_SEPARADORES = re.compile(r"\s*/\s*|\s+o\s+|\s+or\s+|\s*\|\s*")
# Se escriben con «/» pero son una sola cosa.
UNIDOS = frozenset(
    {
        "ci/cd",
        "pub/sub",
        "shadcn/ui",
        "tcp/ip",
        "ui/ux",
        "ux/ui",
        "i/o",
        "a/b testing",
        "e/s",
        "pl/sql",
        "pl/pgsql",
        "as/400",
    }
)


def es_deseable_por_marca(nombre: str) -> bool:
    return bool(_MARCAS_DESEABLE.search(sin_tildes(nombre)))


def _alternativas(texto: str, conocidos: frozenset[str]) -> list[str]:
    entero = _limpiar(texto)
    if not entero:
        return []
    if entero in UNIDOS or entero in conocidos or entero in CUBRE or entero in ALIAS.values():
        return [entero]
    partes = [_limpiar(p) for p in _SEPARADORES.split(texto)]
    partes = [p for p in partes if p]
    return partes if len(partes) > 1 else [entero]


def opciones(nombre: str, conocidos: frozenset[str] = frozenset()) -> tuple[str, ...]:
    """Nombres con los que se puede cumplir un requisito, del más literal al más general.

    «AWS (ECS)» → aws (ecs), ecs, aws. «React o Angular» → react, angular. «Inglés C1» → ingles.
    `conocidos` son los nombres del perfil: un nombre del perfil que tiene «/» no se parte.
    """
    sin_marca = _MARCAS_DESEABLE.sub(" ", sin_tildes(nombre)).strip()
    salida: list[str] = []
    dentro = re.findall(r"\(([^()]*)\)", sin_marca)
    if dentro:
        fuera = re.sub(r"\s*\([^()]*\)\s*", " ", sin_marca).strip()
        salida.append(_limpiar(sin_marca))
        for d in dentro:
            salida.extend(_alternativas(d, conocidos))
        salida.extend(_alternativas(fuera, conocidos))
    else:
        salida.extend(_alternativas(sin_marca, conocidos))
    return tuple(dict.fromkeys(o for o in salida if o))


# Un requisito (izquierda) se cumple con cualquiera de estas herramientas del perfil.
CUBRE: dict[str, tuple[str, ...]] = {
    "javascript": ("typescript",),
    "node.js": ("nestjs", "fastify"),
    "sql": ("postgresql", "mysql", "sql server", "oracle"),
    "bases de datos relacionales": ("postgresql", "mysql", "sql server"),
    "nosql": ("mongodb", "redis", "dynamodb"),
    "ci/cd": ("github actions", "gitlab ci", "argo cd", "jenkins"),
    "kubernetes": ("k8s",),
    "contenedores": ("docker",),
    "vue": ("nuxt",),
    "llms": ("langchain", "langgraph", "openai", "claude"),
    "ia generativa": ("langchain", "langgraph", "llms", "openai", "claude"),
    "inteligencia artificial": ("llms", "langchain", "langgraph", "openai", "claude", "agentes de ia"),
    "colas de mensajes": ("bullmq", "rabbitmq", "kafka", "sqs"),
    "observabilidad": ("grafana", "loki", "prometheus", "langfuse"),
    "cloud": ("aws", "google cloud", "azure"),
    "orm": ("prisma", "typeorm", "sqlalchemy", "sequelize"),
    "migraciones de bases de datos": ("prisma", "alembic", "flyway", "liquibase"),
    "bases de datos": ("postgresql", "mysql", "sql server", "oracle", "mongodb", "redis", "sqlite"),
    "autenticacion": ("jwt", "oauth2", "oauth"),
}


@dataclass(frozen=True)
class Requisito:
    nombre: str
    obligatorio: bool
    anos: int | None = None


@dataclass(frozen=True)
class Perfil:
    """Herramientas con años de experiencia (D32: se carga desde los datos del CV)."""

    herramientas: dict[str, float]
    anos_totales: float = 0

    def _propias(self) -> dict[str, float]:
        """Cada herramienta del perfil por todos sus nombres: «AWS (ECS)» responde a aws (ecs), ecs y aws."""
        conocidos = frozenset(_limpiar(h) for h in self.herramientas)
        propias: dict[str, float] = {}
        for h, anos in self.herramientas.items():
            for o in (normalizar(h), *opciones(h, conocidos)):
                propias[o] = max(anos, propias.get(o, anos))
        return propias

    def anos_en(self, herramienta: str) -> float | None:
        """Años en esa herramienta o, si no la tiene, en la que la cubre (TypeScript cubre JavaScript).

        Si el requisito trae alternativas («React o Angular») o paréntesis («AWS (ECS)»), cuenta la mejor.
        """
        propias = self._propias()
        mejor: float | None = None
        for n in opciones(herramienta, frozenset(propias)):
            anos = propias.get(n)
            if anos is None:
                cubren = [propias[c] for c in CUBRE.get(n, ()) if c in propias]
                anos = max(cubren) if cubren else None
            if anos is not None and (mejor is None or anos > mejor):
                mejor = anos
        return mejor


@dataclass(frozen=True)
class Calce:
    puntaje: int
    brechas: tuple[str, ...]
    cumple: tuple[str, ...]


def calcular_calce(perfil: Perfil, requisitos: list[Requisito]) -> Calce | None:
    vistos: dict[str, Requisito] = {}
    for r in requisitos:
        clave = normalizar(r.nombre)
        previo = vistos.get(clave)
        if es_deseable_por_marca(r.nombre):
            r = Requisito(r.nombre, False, r.anos)
        if previo is None or (r.obligatorio and not previo.obligatorio):
            vistos[clave] = r
    if not vistos:
        return None
    posible = obtenido = 0.0
    faltan_obligatorios: list[str] = []
    faltan_deseables: list[str] = []
    con_menos_anos: list[str] = []
    cumple: list[str] = []
    for r in vistos.values():
        peso = PESO_OBLIGATORIO if r.obligatorio else PESO_DESEABLE
        posible += peso
        tiene = perfil.anos_en(r.nombre)
        if tiene is None:
            (faltan_obligatorios if r.obligatorio else faltan_deseables).append(r.nombre)
            continue
        if r.anos and tiene < r.anos:
            obtenido += peso * (tiene / r.anos)
            con_menos_anos.append(
                f"{r.nombre} ({_anos(tiene)} de {r.anos} {'año' if r.anos == 1 else 'años'})"
            )
        else:
            obtenido += peso
            cumple.append(r.nombre)
    return Calce(
        puntaje=round(100 * obtenido / posible),
        brechas=tuple(faltan_obligatorios + faltan_deseables + con_menos_anos),
        cumple=tuple(cumple),
    )


def _anos(a: float) -> str:
    return str(int(a)) if a == int(a) else f"{a:.1f}".replace(".", ",")
