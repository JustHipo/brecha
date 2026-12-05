"""Fichas, términos y relaciones de la ficha por skill (docs/diseno/ficha-skills.md §4)."""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Engine, Row, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from ia.dominio.calce import Ficha, Relacion
from ia.infraestructura.postgres.tablas import ficha as tf
from ia.infraestructura.postgres.tablas import perfil as tp
from ia.infraestructura.postgres.tablas import relacion as tr
from ia.infraestructura.postgres.tablas import termino as tt


class FichaRepetida(Exception):
    pass


def _ficha(f: Row[Any]) -> Ficha:
    return Ficha(
        f.nombre,
        f.anos,
        f.tipo,
        f.nivel,
        tuple(f.proyectos or ()),
        f.descripcion or "",
        f.deducida,
        f.id,
        f.dominio,
    )


def _relacion(f: Row[Any]) -> Relacion:
    return Relacion(f.termino, f.nombre, f.tipo, f.certeza, f.origen, f.estado, f.aplicada_sola, f.id)


def _valores(x: Ficha) -> dict[str, Any]:
    return {
        "nombre": x.nombre,
        "anos": x.anos,
        "tipo": x.tipo,
        "nivel": x.nivel,
        "dominio": x.dominio,
        "proyectos": list(x.proyectos),
        "descripcion": x.descripcion,
        "deducida": x.deducida,
    }


class RepositorioPostgresDeStack:
    def __init__(self, motor: Engine) -> None:
        self.motor = motor

    # ── Fichas ──────────────────────────────────────────────────────────────

    def fichas(self) -> list[Ficha]:
        with self.motor.connect() as c:
            return [_ficha(f) for f in c.execute(select(tf).order_by(func.lower(tf.c.nombre)))]

    def ficha(self, id: int) -> Ficha | None:
        with self.motor.connect() as c:
            f = c.execute(select(tf).where(tf.c.id == id)).first()
        return _ficha(f) if f else None

    def crear_ficha(self, x: Ficha) -> Ficha:
        ahora = datetime.now(UTC)
        q = insert(tf).values(**_valores(x), creada_en=ahora, actualizada_en=ahora)
        with self.motor.begin() as c:
            if c.execute(select(tf.c.id).where(func.lower(tf.c.nombre) == x.nombre.lower())).first():
                raise FichaRepetida(x.nombre)
            id = c.execute(q.returning(tf.c.id)).scalar_one()
        f = self.ficha(id)
        assert f is not None
        return f

    def editar_ficha(self, id: int, x: Ficha) -> Ficha | None:
        with self.motor.begin() as c:
            otra = c.execute(
                select(tf.c.id).where(func.lower(tf.c.nombre) == x.nombre.lower(), tf.c.id != id)
            ).first()
            if otra:
                raise FichaRepetida(x.nombre)
            n = c.execute(
                update(tf).where(tf.c.id == id).values(**_valores(x), actualizada_en=datetime.now(UTC))
            ).rowcount
        return self.ficha(id) if n else None

    def borrar_ficha(self, id: int) -> bool:
        with self.motor.begin() as c:
            return bool(c.execute(delete(tf).where(tf.c.id == id)).rowcount)

    def reemplazar_anos(self, anos: dict[str, float], fichas: dict[str, Ficha]) -> None:
        """Deja exactamente esas herramientas con esos años; conserva lo demás de las que siguen."""
        ahora = datetime.now(UTC)
        with self.motor.begin() as c:
            actuales = {f.nombre: f.id for f in c.execute(select(tf.c.nombre, tf.c.id))}
            for nombre, id in actuales.items():
                if nombre not in anos:
                    c.execute(delete(tf).where(tf.c.id == id))
            for nombre, a in anos.items():
                if nombre in actuales:
                    c.execute(
                        update(tf).where(tf.c.id == actuales[nombre]).values(anos=a, actualizada_en=ahora)
                    )
                else:
                    base = fichas.get(nombre) or Ficha(nombre, a)
                    v = _valores(base) | {"nombre": nombre[:80], "anos": a}
                    c.execute(insert(tf).values(**v, creada_en=ahora, actualizada_en=ahora))

    def anos_totales(self) -> float:
        with self.motor.connect() as c:
            f = c.execute(select(tp.c.anos_totales).where(tp.c.id == 1)).first()
        return f.anos_totales if f else 0

    def fijar_anos_totales(self, anos: float) -> None:
        ahora = datetime.now(UTC)
        q = insert(tp).values(id=1, herramientas={}, anos_totales=anos, actualizado_en=ahora)
        with self.motor.begin() as c:
            c.execute(
                q.on_conflict_do_update(
                    index_elements=["id"], set_={"anos_totales": anos, "actualizado_en": ahora}
                )
            )

    # ── Relaciones ──────────────────────────────────────────────────────────

    def _select_relaciones(self) -> Any:
        return select(tr, tf.c.nombre).join(tf, tf.c.id == tr.c.ficha_id)

    def relaciones(self, estado: str | None = None) -> list[Relacion]:
        q = self._select_relaciones()
        if estado:
            q = q.where(tr.c.estado == estado)
        with self.motor.connect() as c:
            return [_relacion(f) for f in c.execute(q.order_by(tr.c.id))]

    def relacion(self, id: int) -> Relacion | None:
        with self.motor.connect() as c:
            f = c.execute(self._select_relaciones().where(tr.c.id == id)).first()
        return _relacion(f) if f else None

    def relaciones_de_termino(self, termino: str) -> list[Relacion]:
        with self.motor.connect() as c:
            return [_relacion(f) for f in c.execute(self._select_relaciones().where(tr.c.termino == termino))]

    def guardar_relacion(self, r: Relacion, motivo: str | None = None) -> Relacion | None:
        """Crea o reemplaza la relación de ese término con esa ficha. None si la ficha no existe."""
        ahora = datetime.now(UTC)
        with self.motor.begin() as c:
            ficha_id = c.execute(select(tf.c.id).where(tf.c.nombre == r.ficha)).scalar()
            if ficha_id is None:
                return None
            v = {
                "termino": r.termino[:200],
                "ficha_id": ficha_id,
                "tipo": r.tipo,
                "certeza": r.certeza,
                "origen": r.origen,
                "estado": r.estado,
                "aplicada_sola": r.aplicada_sola,
                "motivo": (motivo or None) and motivo[:300],
                "decidida_en": ahora if r.estado != "propuesta" else None,
            }
            id = c.execute(
                insert(tr)
                .values(**v, creada_en=ahora)
                .on_conflict_do_update(constraint="relacion_termino_ficha_uq", set_=v)
                .returning(tr.c.id)
            ).scalar_one()
        return self.relacion(id)

    def decidir(
        self, id: int, estado: str, tipo: str | None = None, motivo: str | None = None
    ) -> Relacion | None:
        v: dict[str, Any] = {"estado": estado, "decidida_en": datetime.now(UTC), "aplicada_sola": False}
        if tipo:
            v["tipo"] = tipo
        if motivo:
            v["motivo"] = motivo[:300]
        if estado == "confirmada":
            v["origen"] = "persona"
            v["certeza"] = 1.0
        with self.motor.begin() as c:
            n = c.execute(update(tr).where(tr.c.id == id).values(**v)).rowcount
        return self.relacion(id) if n else None

    def aplicadas_solas(self, desde: datetime | None = None) -> list[Relacion]:
        q = self._select_relaciones().where(tr.c.aplicada_sola.is_(True), tr.c.estado == "confirmada")
        if desde:
            q = q.where(tr.c.decidida_en >= desde)
        with self.motor.connect() as c:
            return [_relacion(f) for f in c.execute(q.order_by(tr.c.decidida_en.desc()))]

    # ── Términos ────────────────────────────────────────────────────────────

    def registrar_terminos(self, conteo: dict[str, tuple[str, int]]) -> None:
        """clave → (texto, apariciones). Reemplaza el conteo: se calcula sobre todos los avisos."""
        if not conteo:
            return
        ahora = datetime.now(UTC)
        filas = [
            {"clave": k[:200], "texto": t[:200], "apariciones": n, "visto_en": ahora}
            for k, (t, n) in conteo.items()
        ]
        q = insert(tt).values(filas)
        with self.motor.begin() as c:
            c.execute(
                q.on_conflict_do_update(
                    index_elements=["clave"],
                    set_={"apariciones": q.excluded.apariciones, "texto": q.excluded.texto},
                )
            )

    def terminos(self) -> dict[str, tuple[str, int]]:
        with self.motor.connect() as c:
            return {f.clave: (f.texto, f.apariciones) for f in c.execute(select(tt))}

    def marcar_clasificados(self, claves: list[str]) -> None:
        if not claves:
            return
        with self.motor.begin() as c:
            c.execute(update(tt).where(tt.c.clave.in_(claves)).values(clasificado_en=datetime.now(UTC)))

    def terminos_clasificados(self) -> set[str]:
        with self.motor.connect() as c:
            return {f.clave for f in c.execute(select(tt.c.clave).where(tt.c.clasificado_en.is_not(None)))}

    def terminos_decididos(self) -> set[str]:
        with self.motor.connect() as c:
            return {f.termino for f in c.execute(select(tr.c.termino).distinct())}
