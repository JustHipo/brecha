from ia.dominio.calce import Perfil, Requisito, calcular_calce, es_deseable_por_marca, normalizar, opciones

PERFIL = Perfil({"TypeScript": 2, "Node.js": 1.5, "PostgreSQL": 1, "AWS (ECS)": 0.5}, 2)


def test_normaliza_alias_y_parentesis() -> None:
    assert normalizar("Node") == normalizar("NodeJS") == "node.js"
    assert normalizar("Postgres") == "postgresql"
    assert normalizar("AWS (ECS)") == "aws"
    assert normalizar("Vue.js") == normalizar("Vue 3") == "vue"


def test_sin_requisitos_no_hay_calce() -> None:
    assert calcular_calce(PERFIL, []) is None


def test_todo_cumplido_es_100() -> None:
    c = calcular_calce(PERFIL, [Requisito("TS", True), Requisito("Postgres", False)])
    assert c is not None
    assert c.puntaje == 100
    assert c.brechas == ()
    assert set(c.cumple) == {"TS", "Postgres"}


def test_formula_calculada_a_mano() -> None:
    # Obligatorios: Node.js (2 de 3 años → 2·2/3), Python (falta → 0). Deseables: AWS (1), Docker (falta).
    # Obtenido = 1,333 + 0 + 1 + 0 = 2,333 de 2 + 2 + 1 + 1 = 6 → 38,9 → 39.
    perfil = Perfil({"Node.js": 2, "AWS": 1}, 2)
    c = calcular_calce(
        perfil,
        [
            Requisito("Node.js", True, 3),
            Requisito("Python", True),
            Requisito("AWS", False),
            Requisito("Docker", False),
        ],
    )
    assert c is not None
    assert c.puntaje == 39
    assert c.brechas == ("Python", "Docker", "Node.js (2 de 3 años)")


def test_repetido_cuenta_una_vez_y_gana_obligatorio() -> None:
    c = calcular_calce(Perfil({}, 0), [Requisito("Go", False), Requisito("golang", True)])
    assert c is not None
    assert c.puntaje == 0
    assert c.brechas == ("golang",)


def test_anos_con_decimal_en_la_brecha() -> None:
    c = calcular_calce(Perfil({"Python": 0.5}, 0), [Requisito("Python", True, 2)])
    assert c is not None
    assert c.brechas == ("Python (0,5 de 2 años)",)
    assert c.puntaje == 25


def test_una_herramienta_del_perfil_cubre_a_otra() -> None:
    p = Perfil({"TypeScript": 2, "PostgreSQL": 1, "NestJS": 0.5}, 2)
    c = calcular_calce(
        p, [Requisito("JavaScript", True), Requisito("SQL", True), Requisito("Node.js", True, 1)]
    )
    assert c is not None
    assert c.cumple == ("JavaScript", "SQL")
    assert c.brechas == ("Node.js (0,5 de 1 año)",)


# ── Ficha por skill, F1: alternativas, paréntesis y sinónimos comunes (ficha-skills.md) ──────────


def test_alternativas_cumplen_con_la_mejor_sin_promediar() -> None:
    p = Perfil({"AWS": 1, "PostgreSQL": 2}, 2)
    c = calcular_calce(
        p,
        [Requisito("AWS/GCP", True), Requisito("SQL/NoSQL", True), Requisito("React o Angular", True)],
    )
    assert c is not None
    assert c.cumple == ("AWS/GCP", "SQL/NoSQL")
    assert c.brechas == ("React o Angular",)
    assert c.puntaje == 67


def test_alternativas_toman_los_anos_de_la_mejor() -> None:
    p = Perfil({"Vue 3": 1.3, "Angular": 0.3}, 2)
    assert p.anos_en("React/Vue/Angular") == 1.3
    assert p.anos_en("Vue 3 or React") == 1.3


def test_lo_que_se_escribe_con_barra_y_es_uno_no_se_parte() -> None:
    assert opciones("CI/CD") == ("ci/cd",)
    assert opciones("Pub/Sub") == ("pub/sub",)
    assert opciones("shadcn/ui") == ("shadcn/ui",)
    assert opciones("PL/SQL") == ("pl/sql",)  # es Oracle: no debe calzar con PostgreSQL por «sql»
    assert Perfil({"PostgreSQL": 2}, 2).anos_en("PL/SQL") is None
    p = Perfil({"GitHub Actions": 1}, 1)
    assert p.anos_en("CI/CD") == 1


def test_parentesis_se_prueban_por_dentro_y_por_fuera() -> None:
    assert opciones("AWS (ECS)") == ("aws (ecs)", "ecs", "aws")
    assert PERFIL.anos_en("ECS") == 0.5
    assert PERFIL.anos_en("Amazon ECS") == 0.5
    p = Perfil({"Claude": 1.3}, 1)
    assert p.anos_en("LLM APIs (Claude/ChatGPT)") == 1.3


def test_marca_de_deseable_entre_parentesis() -> None:
    assert es_deseable_por_marca("LangChain/LangGraph (deseable)")
    assert es_deseable_por_marca("LLMs/LangChain (preferido)")
    assert not es_deseable_por_marca("AWS (ECS)")
    p = Perfil({"Python": 1}, 1)
    c = calcular_calce(p, [Requisito("Python", True), Requisito("Go (plus)", True)])
    assert c is not None
    assert c.puntaje == 67  # Go pesa 1 (deseable), no 2
    assert c.brechas == ("Go (plus)",)


def test_ingles_con_nivel_pide_ingles() -> None:
    p = Perfil({"Inglés": 10}, 1)
    for r in ("Inglés C1", "Inglés B2+", "Inglés avanzado", "English (C1)", "inglés"):
        assert p.anos_en(r) == 10, r


def test_sinonimos_comunes() -> None:
    p = Perfil({"Tool calling": 1.3, "Revisión de código": 1.3, "APIs REST": 1.3, "LangChain": 1.3}, 2)
    assert p.anos_en("Function Calling") == 1.3
    assert p.anos_en("Tool use") == 1.3
    assert p.anos_en("Code review") == 1.3
    assert p.anos_en("API REST") == 1.3
    assert p.anos_en("RESTful") == 1.3
    assert p.anos_en("LangChain.js") == 1.3


def test_coberturas_nuevas() -> None:
    p = Perfil({"Grafana": 0.5, "AWS (ECS)": 0.5, "Prisma": 1.3, "BullMQ": 0.5, "JWT": 1.3, "OpenAI": 1.3}, 2)
    assert p.anos_en("Monitoreo") == 0.5
    assert p.anos_en("Cloud") == 0.5
    assert p.anos_en("ORM") == 1.3
    assert p.anos_en("Migraciones de bases de datos") == 1.3
    assert p.anos_en("Colas") == 0.5
    assert p.anos_en("Autenticación") == 1.3
    assert p.anos_en("APIs de LLM") == 1.3
    assert p.anos_en("IA") == 1.3


def test_las_brechas_reales_siguen_rojas() -> None:
    p = Perfil({"Vue 3": 1.3, "AWS (ECS)": 0.5, "PostgreSQL": 1.3, "Node.js": 1.3}, 2)
    for r in ("React", "GCP", "RAG", "Next.js", "Azure", "MongoDB", "Django", "Express"):
        assert p.anos_en(r) is None, r


def test_semilla_de_wikidata_calza_como_mismo_y_viene_curada() -> None:
    from ia.dominio.calce import DetalleDeRequisito
    from ia.dominio.semilla_wikidata import SEMILLA

    c = calcular_calce(Perfil({"Microsoft SQL Server": 2, "Ruby on Rails": 1}, 2), [
        Requisito("MS SQL Server", True),
        Requisito("RoR", True),
    ])  # fmt: skip
    assert c is not None and c.puntaje == 100
    d: DetalleDeRequisito = c.detalle[0]
    assert (d.ficha, d.tipo, d.origen) == ("Microsoft SQL Server", "mismo", "wikidata")
    # Los alias revisados a mano que darían verde falso no están (otro idioma, otra cosa).
    for malo in ("azul", "bashkir", "framework java", "microsoft java", "sora", "twitter snowflake"):
        assert malo not in SEMILLA
    # React y Vue (y Angular) nunca se vuelven lo mismo por la semilla.
    marcos = {"react", "vue", "vue.js", "angular"}
    assert not any(k in marcos and v in marcos and k != v for k, v in SEMILLA.items())
    assert calcular_calce(Perfil({"React": 2}, 2), [Requisito("Vue", True)]).puntaje == 0  # type: ignore[union-attr]
