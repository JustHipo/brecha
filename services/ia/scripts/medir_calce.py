"""Mide el rojo falso: compara el calce guardado de tus avisos con el que da el código de hoy.

Uso: .venv/bin/python scripts/medir_calce.py <carpeta> [--fichas]
La carpeta queda fuera del repo (tus datos no entran, ADR 0008) y trae lo que exporta la API de IA:
- perfil.json: GET /api/ia/perfil ({herramientas, anosTotales})
- avisos.json: GET /api/ia/avisos (items con calce, brechas y postulacionId), el «antes»
- det/<id>.json: GET /api/ia/avisos/<id> de cada aviso (sus requisitos)
- con --fichas, también stack.json (GET /api/ia/stack) y relaciones.json
  (GET /api/ia/stack/relaciones?estado=confirmada)
Solo cuenta los avisos ligados a una postulación y con calce. No escribe nada.
"""

import json
import sys
from collections import Counter
from pathlib import Path

from ia.dominio.calce import Ficha, Perfil, Relacion, Requisito, calcular_calce
from ia.dominio.semilla_wikidata import SEMILLA

# Lo que de verdad le falta a Juan y debe seguir rojo (docs/diseno/ficha-skills.md, F6).
DEBEN_SEGUIR_ROJOS = ("React", "GCP", "RAG")


def perfil_de(carpeta: Path, con_fichas: bool) -> Perfil:
    p = json.loads((carpeta / "perfil.json").read_text())
    if not con_fichas:
        return Perfil(p["herramientas"], p.get("anosTotales") or 0)
    s = json.loads((carpeta / "stack.json").read_text())
    rels = json.loads((carpeta / "relaciones.json").read_text())["items"]
    fichas = tuple(
        Ficha(f["nombre"], f["anos"] or 0, f["tipo"], f["nivel"], tuple(f["proyectos"]), f["descripcion"])
        for f in s["fichas"]
    )
    return Perfil(
        {f.nombre: f.anos for f in fichas},
        s.get("anosTotales") or 0,
        fichas,
        tuple(
            Relacion(r["termino"], r["ficha"], r["tipo"], r["certeza"], r["origen"], r["estado"])
            for r in rels
        ),
    )


def main() -> None:
    carpeta = Path(sys.argv[1])
    perfil = perfil_de(carpeta, "--fichas" in sys.argv)
    antes = {a["id"]: a for a in json.loads((carpeta / "avisos.json").read_text())["items"]}
    rojas_antes = rojas_despues = ambar = 0
    calce_antes: list[int] = []
    calce_despues: list[int] = []
    salieron: Counter[str] = Counter()
    siguen: Counter[str] = Counter()
    por_semilla: Counter[str] = Counter()
    for f in sorted((carpeta / "det").glob("*.json")):
        v = json.loads(f.read_text())
        a = antes.get(v["id"])
        if not a or not a.get("postulacionId") or a.get("calce") is None:
            continue
        reqs = [Requisito(r["nombre"], r["obligatorio"], r.get("anos")) for r in v.get("requisitos") or []]
        c = calcular_calce(perfil, reqs)
        if c is None:
            continue
        faltan = {d.requisito for d in c.detalle if d.estado == "falta"}
        ambar += sum(d.estado in ("parecido", "menos_anos") for d in c.detalle)
        por_semilla.update(d.requisito for d in c.detalle if d.origen == "wikidata")
        rojas_antes += len(a["brechas"])
        rojas_despues += len(faltan)
        calce_antes.append(a["calce"])
        calce_despues.append(c.puntaje)
        for b in a["brechas"]:
            (siguen if b in faltan else salieron)[b] += 1
    n = len(calce_antes)
    if not n:
        sys.exit("No hay avisos ligados con calce en esa carpeta")
    print(f"avisos {n} · alias de Wikidata en el código: {len(SEMILLA)}")
    print(f"marcas rojas {rojas_antes} → {rojas_despues} ({rojas_despues - rojas_antes:+d}) · ámbar {ambar}")
    print(f"calce medio {sum(calce_antes) / n:.1f} → {sum(calce_despues) / n:.1f}")
    print("salieron:", ", ".join(f"{k} {v}" for k, v in salieron.most_common(40)))
    print("siguen rojas:", ", ".join(f"{k} {v}" for k, v in siguen.most_common(20)))
    print(
        "calzaron por Wikidata:", ", ".join(f"{k} {v}" for k, v in por_semilla.most_common(15)) or "ninguno"
    )
    for t in DEBEN_SEGUIR_ROJOS:
        print(f"  {t}: {'sigue rojo' if siguen[t] else 'YA NO ES ROJO (revisar)'} ({siguen[t]} avisos)")


if __name__ == "__main__":
    main()
