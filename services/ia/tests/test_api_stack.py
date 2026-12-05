"""API de Mi stack (docs/diseno/ficha-skills.md): fichas, relaciones, cola y clasificación."""

import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from ia.entradas.api import crear_app
from ia.entradas.servicios import Servicios
from ia.infraestructura.config import cargar_config
from ia.infraestructura.postgres.motor import crear_motor
from tests.dobles_avisos import ModeloFalso, NucleoFalso
from tests.test_api import CFG, EstadoFijo, verificador
from tests.test_credenciales import LlaveroEnMemoria

H = {"Authorization": "Bearer tok-consola"}


@pytest.fixture
def cliente():  # type: ignore[no-untyped-def]
    url = os.environ.get("IA_DATABASE_URL_PRUEBAS") or cargar_config().ia_database_url.replace(
        "/brecha", "/brecha_pruebas"
    )
    motor = crear_motor(url)
    with motor.begin() as c:
        c.execute(text("TRUNCATE ia.aviso, ia.perfil, ia.traza, ia.ficha, ia.relacion, ia.termino"))
    modelo = ModeloFalso(
        terminos={"docker": ("NestJS", "parecido", 0.6), "postgresql": ("NestJS", "mismo", 0.99)}
    )
    s = Servicios(CFG, LlaveroEnMemoria(), motor, modelo=modelo, nucleo=NucleoFalso([]))
    app = crear_app(CFG, verificador({"tok-consola": "sesion"}), EstadoFijo(), LlaveroEnMemoria(), s)
    return TestClient(app, base_url="http://127.0.0.1:4400")


def aviso(c: TestClient, n: int, texto: str) -> str:
    cuerpo = {
        "url": f"https://ejemplo.test/{n}",
        "titulo": "Backend",
        "empresa": "Ficticia",
        "texto": texto,
        "modalidad": "remoto",
    }
    r = c.post("/api/ia/avisos", json=cuerpo, headers=H)
    assert r.status_code == 201
    return str(r.json()["id"])


def test_rutas_piden_token(cliente) -> None:  # type: ignore[no-untyped-def]
    assert cliente.get("/api/ia/stack").status_code == 401
    assert cliente.post("/api/ia/stack/fichas", json={"nombre": "X", "anos": 1}).status_code == 401


def test_fichas_validan_y_recalculan(cliente) -> None:  # type: ignore[no-untyped-def]
    id_aviso = aviso(cliente, 1, "Buscamos NestJS y Python.")
    assert cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()["calce"] is None  # sin perfil

    r = cliente.post(
        "/api/ia/stack/fichas",
        json={"nombre": "NestJS", "anos": 1.5, "nivel": "personal", "proyectos": ["Brecha", "Brecha", " "]},
        headers=H,
    )
    assert r.status_code == 400  # un proyecto vacío no pasa
    r = cliente.post(
        "/api/ia/stack/fichas",
        json={"nombre": "NestJS", "anos": 1.5, "nivel": "personal", "proyectos": ["Brecha", "Brecha"]},
        headers=H,
    )
    assert r.status_code == 201, r.text
    f = r.json()["ficha"]
    assert f["proyectos"] == ["Brecha"] and f["deducida"] is False
    assert (
        cliente.post("/api/ia/stack/fichas", json={"nombre": "nestjs", "anos": 1}, headers=H).status_code
        == 409
    )
    assert (
        cliente.post(
            "/api/ia/stack/fichas", json={"nombre": "Go", "anos": 1, "nivel": "experto"}, headers=H
        ).status_code
        == 400
    )

    d = cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()
    assert d["calce"] == 40  # NestJS de proyecto personal (0,8·2) de 4
    nest = next(x for x in d["detalle"] if x["requisito"] == "NestJS")
    assert (nest["estado"], nest["nivel"], nest["proyectos"]) == ("cumple", "personal", ["Brecha"])

    r = cliente.put(
        f"/api/ia/stack/fichas/{f['id']}",
        json={"nombre": "NestJS", "anos": 1.5, "nivel": "produccion"},
        headers=H,
    )
    assert r.status_code == 200
    assert cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()["calce"] == 50
    s = cliente.get("/api/ia/stack", headers=H).json()
    assert [x["nombre"] for x in s["fichas"]] == ["NestJS"] and s["pesos"]["parecido"] == 0.5
    assert (
        cliente.put("/api/ia/stack/fichas/9999", json={"nombre": "X", "anos": 1}, headers=H).status_code
        == 404
    )


def test_dominio_es_informativo_y_lo_escribe_la_persona(cliente) -> None:  # type: ignore[no-untyped-def]
    id_aviso = aviso(cliente, 1, "Buscamos NestJS y Python.")
    base = {"nombre": "NestJS", "anos": 2, "nivel": "produccion"}
    f = cliente.post("/api/ia/stack/fichas", json=base, headers=H).json()["ficha"]
    assert f["dominio"] is None
    calce_sin = cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()["calce"]

    r = cliente.put(f"/api/ia/stack/fichas/{f['id']}", json={**base, "dominio": "avanzado"}, headers=H)
    assert r.status_code == 200 and r.json()["ficha"]["dominio"] == "avanzado"
    d = cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()
    assert d["calce"] == calce_sin  # no pesa en el calce (FS-D24)
    nest = next(x for x in d["detalle"] if x["requisito"] == "NestJS")
    assert (nest["nivel"], nest["dominio"]) == ("produccion", "avanzado")
    s = cliente.get("/api/ia/stack", headers=H).json()
    assert s["dominios"] == ["basico", "intermedio", "avanzado"] and s["fichas"][0]["dominio"] == "avanzado"

    malo = cliente.put(f"/api/ia/stack/fichas/{f['id']}", json={**base, "dominio": "experto"}, headers=H)
    assert malo.status_code == 400 and malo.json()["campo"] == "dominio"
    r = cliente.put(f"/api/ia/stack/fichas/{f['id']}", json={**base, "dominio": None}, headers=H)
    assert r.json()["ficha"]["dominio"] is None


def test_relaciones_de_la_persona_y_de_la_ia(cliente) -> None:  # type: ignore[no-untyped-def]
    cliente.post("/api/ia/stack/fichas", json={"nombre": "NestJS", "anos": 2}, headers=H)
    id_aviso = aviso(cliente, 2, "Buscamos NestJS y Docker.")
    assert cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()["brechas"] == ["Docker"]

    # La IA propone un parecido: queda pendiente y no cambia el calce.
    r = cliente.post(
        "/api/ia/stack/relaciones",
        json={"termino": "Docker", "ficha": "NestJS", "tipo": "parecido", "origen": "ia", "certeza": 0.7},
        headers=H,
    )
    assert r.status_code == 201 and r.json()["relacion"]["estado"] == "propuesta"
    cola = cliente.get("/api/ia/stack/relaciones?estado=propuesta", headers=H).json()["items"]
    assert [(x["termino"], x["impacto"]) for x in cola] == [("docker", 1)]

    # La persona la confirma como «mismo» (para la prueba) y el calce sube.
    d = cliente.post(
        "/api/ia/stack/relaciones/decidir",
        json={"ids": [cola[0]["id"]], "accion": "confirmar", "tipo": "mismo"},
        headers=H,
    ).json()
    assert d["items"][0]["estado"] == "confirmada" and d["items"][0]["origen"] == "persona"
    assert cliente.get(f"/api/ia/avisos/{id_aviso}", headers=H).json()["calce"] == 100

    # La IA ya no pisa lo que decidió la persona.
    r = cliente.post(
        "/api/ia/stack/relaciones",
        json={"termino": "docker", "ficha": "NestJS", "tipo": "parecido", "origen": "ia", "certeza": 0.99},
        headers=H,
    )
    assert r.json()["yaDecidida"] is True and r.json()["relacion"]["tipo"] == "mismo"

    # Un «mismo» de la IA con certeza alta se aplica solo y queda en aplicadas-solas.
    r = cliente.post(
        "/api/ia/stack/relaciones",
        json={"termino": "Nest", "ficha": "NestJS", "tipo": "mismo", "origen": "ia", "certeza": 0.95},
        headers=H,
    )
    assert r.json()["relacion"]["aplicadaSola"] is True
    assert [
        x["termino"] for x in cliente.get("/api/ia/stack/aplicadas-solas", headers=H).json()["items"]
    ] == ["nestjs"]
    assert (
        cliente.post(
            "/api/ia/stack/relaciones",
            json={"termino": "Go", "ficha": "No existe", "tipo": "mismo"},
            headers=H,
        ).status_code
        == 404
    )


def test_terminos_en_rojo_y_clasificar_con_estimado(cliente) -> None:  # type: ignore[no-untyped-def]
    cliente.post("/api/ia/stack/fichas", json={"nombre": "NestJS", "anos": 2}, headers=H)
    for n in range(3):
        aviso(cliente, 10 + n, "Buscamos NestJS, Docker y PostgreSQL.")
    # Al procesar, la IA ya miró los términos nuevos (son pocos): PostgreSQL quedó como «mismo» seguro.
    t = cliente.get("/api/ia/stack/terminos", headers=H).json()
    assert [(x["termino"], x["avisosEnRojo"], x["revisadoPorIa"]) for x in t["items"]] == [
        ("docker", 3, True)
    ]
    assert t["items"][0]["texto"] == "Docker" and t["items"][0]["descartada"] is False

    est = cliente.post("/api/ia/stack/clasificar", json={}, headers=H).json()
    # Los avisos pegados ya pasaron por la clasificación automática (pocos términos): no queda nada.
    assert est["estimado"] is True and est["terminos"] == 0
    rels = {x["termino"]: x for x in cliente.get("/api/ia/stack/relaciones", headers=H).json()["items"]}
    assert rels["postgresql"]["aplicadaSola"] is True and rels["docker"]["estado"] == "propuesta"
    [docker] = cliente.get("/api/ia/stack/terminos", headers=H).json()["items"]
    assert docker["propuestaPendiente"] is True
