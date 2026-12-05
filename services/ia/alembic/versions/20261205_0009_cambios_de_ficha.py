"""Historial de cambios de fichas (ficha-skills.md, F8): quién creó, editó o quitó cada ficha, con qué
motivo y cómo estaba antes, para que lo que hizo una IA por MCP se pueda revisar y revertir (FS-D25).

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cambio_ficha",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("accion", sa.String(10), nullable=False),
        sa.Column("origen", sa.String(20), nullable=False),
        sa.Column("ficha_id", sa.Integer),
        sa.Column("ficha", sa.String(80), nullable=False),
        sa.Column("antes", JSONB),
        sa.Column("despues", JSONB),
        sa.Column("motivo", sa.String(300)),
        sa.Column("lote", sa.String(36)),
        sa.Column("creado_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revertido_en", sa.DateTime(timezone=True)),
        schema="ia",
    )
    op.create_index("cambio_ficha_creado_idx", "cambio_ficha", ["creado_en"], schema="ia")


def downgrade() -> None:
    op.drop_index("cambio_ficha_creado_idx", table_name="cambio_ficha", schema="ia")
    op.drop_table("cambio_ficha", schema="ia")
