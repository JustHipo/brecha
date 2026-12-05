"""Genera src/ia/dominio/semilla_wikidata.json: alias de tecnologías sacados de Wikidata (CC0).

Uso: uv run python scripts/semilla_wikidata.py
Busca cada nombre canónico de la lista, toma la entidad cuya descripción dice que es software, lenguaje,
base de datos o servicio, y guarda sus alias en inglés y español apuntando al nombre canónico
(docs/diseno/ficha-skills.md, FS-D20). Se corre a mano y el resultado se revisa antes de subirlo.
"""

import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from ia.dominio.calce import ALIAS, UNIDOS, _limpiar

API = "https://www.wikidata.org/w/api.php"
UA = {"User-Agent": "brecha-semilla/1.0 (herramienta local; uso personal)"}
SALIDA = Path(__file__).resolve().parents[1] / "src" / "ia" / "dominio" / "semilla_wikidata.py"

# Revisados a mano el 5-dic-2026: alias de Wikidata que en un aviso darían un verde falso (otro idioma, otra
# cosa con el mismo nombre, un producto distinto de la misma empresa). Se excluyen también al regenerar.
EXCLUIDOS = {
    "azul",
    "bana",
    "bana language",
    "bashkir",
    "bashkir language",
    "bashkort",
    "baskir",
    "basquirio",
    "idioma bashkir",
    "idioma baskir",
    "discord snowflake",
    "instagram snowflake",
    "twitter snowflake",
    "snowflake id",
    "tableau vivant",
    "tableaux vivants",
    "framework java",
    "microsoft java",
    "sora",
    "sora (generacion de video)",
    "sora openai",
    "openai sora",
    "urbi",
    "windows cloud",
    "windows sql",
    "power bi desktop template",
    "open source firebase alternative",
    "scikit",
    "r commander",
    "njs",
    "nginx javascript",
    "rabbitmq c",
    "applicationcontext",
    "action mailer",
    "action web service",
    "content tracker",
    "the stupid content tracker",
    "gnu s",
    "zeit",
    "torch",
}

CANONICOS = """
Python|JavaScript|TypeScript|Java|Go|Rust|C#|C++|PHP|Ruby|Kotlin|Swift|Scala|Dart|R|Elixir|Node.js|NestJS|
Express.js|Fastify|Django|Flask|FastAPI|Spring Boot|Spring Framework|Laravel|Ruby on Rails|.NET|ASP.NET Core|
React|Angular|Vue.js|Nuxt|Next.js|Svelte|Tailwind CSS|Bootstrap|jQuery|Redux|RxJS|Storybook|Vite|Webpack|
npm|pnpm|Yarn|Deno|Bun|PostgreSQL|MySQL|MariaDB|MongoDB|Redis|SQLite|Oracle Database|Microsoft SQL Server|
Elasticsearch|OpenSearch|Amazon DynamoDB|Apache Kafka|RabbitMQ|Apache Cassandra|Neo4j|Docker|Kubernetes|
Terraform|Ansible|Helm|Amazon Web Services|Google Cloud Platform|Microsoft Azure|AWS Lambda|Amazon S3|
Amazon ECS|Google BigQuery|GitHub Actions|GitLab|Jenkins|Argo CD|Prometheus|Grafana|Datadog|Sentry|Git|
GitHub|Bitbucket|GraphQL|OpenAPI Specification|JSON Web Token|OAuth|gRPC|WebSocket|LangChain|LlamaIndex|
pgvector|Pinecone|OpenAI|Claude|Model Context Protocol|Hugging Face|Prisma|TypeORM|SQLAlchemy|Pydantic|
Jest|Vitest|Playwright|Cypress|pytest|Selenium|Mocha|Figma|Jira|Linux|Bash|Power BI|Tableau|Apache Airflow|
Apache Spark|pandas|NumPy|TensorFlow|PyTorch|scikit-learn|n8n|Supabase|Firebase|Vercel|Heroku|Nginx|
Electron|React Native|Flutter|Ionic|Three.js|D3.js|Celery|Zod|Sass|Kibana|Logstash|Snowflake|dbt|Looker
""".replace("\n", "").split("|")

TIPOS = re.compile(
    r"software|framework|library|programming language|language|database|platform|service|tool|"
    r"system|protocol|specification|format|engine|runtime|package manager|bundler|cloud|company|"
    r"model|standard|lenguaje|biblioteca|plataforma|servicio",
    re.I,
)


def pedir(params: dict[str, str]) -> dict:  # type: ignore[type-arg]
    url = API + "?" + urllib.parse.urlencode({**params, "format": "json", "maxlag": "5"})
    for intento in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
                return json.loads(r.read())  # type: ignore[no-any-return]
        except urllib.error.HTTPError as e:
            if e.code != 429 or intento == 5:
                raise
            espera = int(e.headers.get("Retry-After") or 0) or 5 * (intento + 1)
            time.sleep(espera)
    raise RuntimeError("sin respuesta")


def buscar(nombre: str) -> str | None:
    r = pedir(
        {"action": "wbsearchentities", "search": nombre, "language": "en", "type": "item", "limit": "7"}
    )
    for x in r.get("search", []):
        if TIPOS.search(x.get("description", "")):
            return str(x["id"])
    return None


def modulo(semilla: dict[str, str]) -> str:
    """Un módulo de Python y no un JSON: así entra solo en el ejecutable de PyInstaller."""
    filas = "".join(f"    {k!r}: {v!r},\n" for k, v in sorted(semilla.items()))
    return (
        '"""Alias de tecnología sacados de Wikidata (CC0): nombre alternativo → nombre canónico (FS-D20).\n\n'
        "Lo genera scripts/semilla_wikidata.py; no se edita a mano.\n"
        "Para quitar un alias, súmalo a EXCLUIDOS en ese script.\n"
        '"""\n\n'
        f"SEMILLA: dict[str, str] = {{\n{filas}}}\n"
    )


def main() -> None:
    semilla: dict[str, str] = {}
    canonicas = {_limpiar(c) for c in CANONICOS}
    for nombre in CANONICOS:
        canonico = _limpiar(nombre)
        qid = buscar(nombre)
        if not qid:
            print(f"sin entidad: {nombre}", file=sys.stderr)
            continue
        e = pedir({"action": "wbgetentities", "ids": qid, "props": "labels|aliases", "languages": "en|es"})
        ent = e["entities"][qid]
        nombres = [v["value"] for v in ent.get("labels", {}).values()]
        for lista in ent.get("aliases", {}).values():
            nombres.extend(a["value"] for a in lista)
        for n in nombres:
            k = _limpiar(n)
            # Fuera: cortos, ambiguos, ya resueltos por ALIAS, otros canónicos, excluidos y los con «/».
            if (
                len(k) < 3
                or k == canonico
                or k in ALIAS
                or k in canonicas
                or k in UNIDOS
                or k in EXCLUIDOS
                or "/" in k
            ):
                continue
            if k in semilla and semilla[k] != canonico:
                semilla[k] = ""  # dos canónicos reclaman el mismo alias: se descarta
                continue
            semilla[k] = canonico
        time.sleep(1.2)
    limpia = {k: v for k, v in sorted(semilla.items()) if v}
    SALIDA.write_text(modulo(limpia), encoding="utf-8")
    print(f"{len(limpia)} alias en {SALIDA}")


if __name__ == "__main__":
    main()
