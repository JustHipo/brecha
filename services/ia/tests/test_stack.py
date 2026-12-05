"""Ficha por skill (docs/diseno/ficha-skills.md): calce con fichas y relaciones, y el diccionario."""

from datetime import UTC, datetime

from ia.aplicacion.casos.stack import ClasificarTerminos, contar_terminos, relacion_desde_propuesta, rojos
from ia.aplicacion.puertos import AvisoGuardado, PropuestaDeTermino
from ia.dominio.aviso import Aviso
from ia.dominio.calce import Ficha, Perfil, Relacion, Requisito, calcular_calce
from tests.dobles_avisos import ModeloFalso, Trazas


def perfil(*relaciones: Relacion, **niveles: str) -> Perfil:
    anos = {"Fastify": 1.0, "Tool calling": 1.3, "Claude Code": 0.5, "Vue 3": 1.3}
    fichas = tuple(Ficha(n, a, nivel=niveles.get(n.replace(" ", "_"))) for n, a in anos.items())
    return Perfil(anos, 2, fichas, relaciones)


def test_sin_niveles_ni_relaciones_el_calce_es_el_de_antes() -> None:
    reqs = [Requisito("Fastify", True), Requisito("React", True), Requisito("Vue", False)]
    antes = calcular_calce(
        Perfil({"Fastify": 1.0, "Tool calling": 1.3, "Claude Code": 0.5, "Vue 3": 1.3}, 2), reqs
    )
    despues = calcular_calce(perfil(), reqs)
    assert antes is not None and despues is not None
    assert (antes.puntaje, antes.brechas) == (despues.puntaje, despues.brechas) == (60, ("React",))


def test_mismo_cuenta_completo_y_parecido_la_mitad() -> None:
    p = perfil(
        Relacion("express", "Fastify", "parecido"),
        Relacion("cursor", "Claude Code", "parecido"),
        Relacion("coding agentico", "Claude Code", "mismo"),
    )
    c = calcular_calce(p, [Requisito("Express", True), Requisito("Coding agéntico", True)])
    assert c is not None
    assert c.puntaje == 75  # (2·0,5 + 2) / 4
    assert c.cumple == ("Coding agéntico",)
    assert c.brechas == ("Express (parecida: Fastify)",)
    express = c.detalle[0]
    assert (express.estado, express.ficha, express.tipo, express.por) == (
        "parecido",
        "Fastify",
        "parecido",
        "express",
    )


def test_el_nivel_pondera_suave() -> None:
    reqs = [Requisito("Fastify", True)]
    for nivel, puntaje in (("produccion", 100), ("personal", 80), ("curso", 50)):
        c = calcular_calce(perfil(Fastify=nivel), reqs)
        assert c is not None and c.puntaje == puntaje, nivel
        assert c.detalle[0].estado == "cumple" and c.detalle[0].nivel == nivel


def test_propuestas_y_descartadas_no_cuentan() -> None:
    p = perfil(
        Relacion("express", "Fastify", "parecido", estado="propuesta"),
        Relacion("koa", "Fastify", "parecido", estado="descartada"),
    )
    c = calcular_calce(p, [Requisito("Express", True), Requisito("Koa", True)])
    assert c is not None and c.puntaje == 0 and c.brechas == ("Express", "Koa")


def test_relacion_a_una_ficha_que_no_existe_se_ignora() -> None:
    c = calcular_calce(perfil(Relacion("django", "Django", "mismo")), [Requisito("Django", True)])
    assert c is not None and c.brechas == ("Django",)


def test_alternativas_eligen_la_mejor_contando_nivel_y_parecido() -> None:
    p = perfil(Relacion("react", "Vue 3", "parecido"), Vue_3="curso")
    # React parecido a Vue (0,5) contra Vue de curso (0,5): empate; gana la propia.
    c = calcular_calce(p, [Requisito("React o Vue", True)])
    assert c is not None and c.puntaje == 50
    assert c.detalle[0].tipo == "propia" and c.detalle[0].por == "vue"


def test_detalle_trae_respaldo_deducida_y_cita() -> None:
    p = Perfil(
        {"Tool calling": 1.3},
        2,
        (Ficha("Tool calling", 1.3, nivel="produccion", proyectos=("uPlanner", "Brecha"), deducida=True),),
    )
    c = calcular_calce(p, [Requisito("Function calling", True, cita="Experiencia con function calling")])
    assert c is not None
    d = c.detalle[0]
    assert (d.ficha, d.tipo, d.proyectos, d.deducida, d.cita) == (
        "Tool calling",
        "propia",
        ("uPlanner", "Brecha"),
        True,
        "Experiencia con function calling",
    )


# ── Diccionario: contar, propuestas y clasificación en lote ──────────────────────


def guardado(n: int, *reqs: Requisito, p: Perfil | None = None) -> AvisoGuardado:
    a = Aviso(f"https://ejemplo.test/{n}", "Backend", "Ficticia", "otra", "remoto", "manual", "texto")
    calce = calcular_calce(p or perfil(), list(reqs))
    return AvisoGuardado(str(n), a, tuple(reqs), calce, None)


def test_contar_y_rojos_por_alternativa() -> None:
    avisos = [
        guardado(1, Requisito("React o Angular", True), Requisito("Fastify", True)),
        guardado(2, Requisito("React", True)),
    ]
    conteo = contar_terminos(avisos)
    assert conteo["react"][1] == 2 and conteo["angular"][1] == 1 and conteo["fastify"][1] == 1
    # El texto de una alternativa es el trozo como lo escribió el aviso, no la clave.
    assert conteo["angular"][0] == "Angular" and conteo["react"][0] == "React"
    otro = contar_terminos([guardado(3, Requisito("AWS (ECS)", True))])
    assert {k: v[0] for k, v in otro.items()} == {"aws (ecs)": "AWS (ECS)", "ecs": "ECS", "aws": "AWS"}
    r = rojos(avisos)
    assert r["react"] == 2 and r["angular"] == 1 and "fastify" not in r


def test_relacion_desde_propuesta_solo_aplica_sola_un_mismo_seguro() -> None:
    fichas = {"Tool calling", "Fastify"}
    a = relacion_desde_propuesta(PropuestaDeTermino("Tool use", "Tool calling", "mismo", 0.95), fichas)
    b = relacion_desde_propuesta(PropuestaDeTermino("Express", "Fastify", "parecido", 0.99), fichas)
    c = relacion_desde_propuesta(PropuestaDeTermino("Tool use", "Tool calling", "mismo", 0.8), fichas)
    assert a is not None and (a.estado, a.aplicada_sola, a.termino) == ("confirmada", True, "tool calling")
    assert b is not None and (b.estado, b.aplicada_sola) == ("propuesta", False)
    assert c is not None and c.estado == "propuesta"
    assert relacion_desde_propuesta(PropuestaDeTermino("X", "No existe", "mismo", 1), fichas) is None
    assert relacion_desde_propuesta(PropuestaDeTermino("X", None, None, 1), fichas) is None


class StackEnMemoria:
    def __init__(self, fichas: list[Ficha]) -> None:
        self._fichas = fichas
        self.relaciones: dict[tuple[str, str], Relacion] = {}
        self.clasificados: set[str] = set()

    def fichas(self) -> list[Ficha]:
        return self._fichas

    def terminos_clasificados(self) -> set[str]:
        return set(self.clasificados)

    def terminos_decididos(self) -> set[str]:
        return {t for t, _ in self.relaciones}

    def guardar_relacion(self, r: Relacion, motivo: str | None = None) -> Relacion | None:
        if r.ficha not in {f.nombre for f in self._fichas}:
            return None
        self.relaciones[(r.termino, r.ficha)] = r
        return r

    def marcar_clasificados(self, claves: list[str]) -> None:
        self.clasificados.update(claves)


def test_clasificar_en_lote_estima_aplica_y_no_vuelve_a_preguntar() -> None:
    avisos = [
        guardado(
            1, Requisito("Coding agéntico", True), Requisito("Express", True), Requisito("Django", True)
        ),
        guardado(2, Requisito("Express", True)),
    ]
    modelo = ModeloFalso(
        terminos={"coding agentico": ("Claude Code", "mismo", 0.97), "express": ("Fastify", "parecido", 0.8)}
    )
    stack = StackEnMemoria([Ficha("Claude Code", 0.5), Ficha("Fastify", 1.0)])
    caso = ClasificarTerminos(modelo, stack, Trazas(), lambda: datetime(2026, 12, 5, tzinfo=UTC), (0.4, 1.6))

    est = caso.ejecutar(avisos, estimar=True)
    assert est.estimado and est.terminos == 3 and est.estimado_usd > 0 and modelo.terminos_pedidos == []
    assert caso.ejecutar(avisos, maximo=2).error == "demasiados_terminos"

    r = caso.ejecutar(avisos)
    pedidos = modelo.terminos_pedidos
    assert len(pedidos) == 1 and pedidos[0][0] == "express"  # el más repetido primero
    assert set(pedidos[0]) == {"express", "coding agentico", "django"}
    assert r.propuestas == 2 and [a.termino for a in r.aplicadas_solas] == ["coding agentico"]
    assert stack.relaciones[("express", "Fastify")].estado == "propuesta"
    assert stack.clasificados == {"express", "coding agentico", "django"}

    otra = caso.ejecutar(avisos)
    assert otra.terminos == 0 and len(modelo.terminos_pedidos) == 1
