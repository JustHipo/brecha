"""Ficha por skill (docs/diseno/ficha-skills.md §4): fichas, términos de los avisos y relaciones con
su propia certeza, y el calce de cada aviso requisito por requisito. Las herramientas del perfil pasan
a fichas sin nivel: el calce queda igual hasta que la persona cargue niveles.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-05
"""

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ficha",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("nombre", sa.String(80), nullable=False, unique=True),
        sa.Column("tipo", sa.String(20), nullable=False, server_default="herramienta"),
        sa.Column("nivel", sa.String(20)),
        sa.Column("anos", sa.Float, nullable=False),
        sa.Column("proyectos", JSONB, nullable=False, server_default="[]"),
        sa.Column("descripcion", sa.Text, nullable=False, server_default=""),
        sa.Column("deducida", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("creada_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("actualizada_en", sa.DateTime(timezone=True), nullable=False),
        schema="ia",
    )
    op.create_table(
        "termino",
        sa.Column("clave", sa.String(200), primary_key=True),
        sa.Column("texto", sa.String(200), nullable=False),
        sa.Column("apariciones", sa.Integer, nullable=False, server_default="0"),
        sa.Column("visto_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("clasificado_en", sa.DateTime(timezone=True)),
        schema="ia",
    )
    op.create_table(
        "relacion",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("termino", sa.String(200), nullable=False),
        sa.Column("ficha_id", sa.Integer, sa.ForeignKey("ia.ficha.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tipo", sa.String(20), nullable=False),
        sa.Column("certeza", sa.Float, nullable=False),
        sa.Column("origen", sa.String(20), nullable=False),
        sa.Column("estado", sa.String(20), nullable=False),
        sa.Column("aplicada_sola", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("motivo", sa.String(300)),
        sa.Column("creada_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decidida_en", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("termino", "ficha_id", name="relacion_termino_ficha_uq"),
        schema="ia",
    )
    op.create_index("relacion_estado_idx", "relacion", ["estado"], schema="ia")
    op.add_column("aviso", sa.Column("detalle", JSONB), schema="ia")

    # Las herramientas del perfil pasan a fichas sin nivel; los años no se pierden.
    c = op.get_bind()
    fila = c.execute(sa.text("SELECT herramientas FROM ia.perfil WHERE id = 1")).first()
    if fila and fila[0]:
        ahora = datetime.now(UTC)
        for nombre, anos in dict(fila[0]).items():
            c.execute(
                sa.text(
                    "INSERT INTO ia.ficha (nombre, anos, creada_en, actualizada_en) "
                    "VALUES (:n, :a, :t, :t) ON CONFLICT (nombre) DO NOTHING"
                ),
                {"n": str(nombre)[:80], "a": float(anos), "t": ahora},
            )


def downgrade() -> None:
    op.drop_column("aviso", "detalle", schema="ia")
    op.drop_index("relacion_estado_idx", table_name="relacion", schema="ia")
    op.drop_table("relacion", schema="ia")
    op.drop_table("termino", schema="ia")
    op.drop_table("ficha", schema="ia")
