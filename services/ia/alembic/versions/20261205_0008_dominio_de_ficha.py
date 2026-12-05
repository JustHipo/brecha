"""Dominio de cada ficha (FS-D24): básico, intermedio o avanzado, según la persona. Informativo: el calce
no lo usa. Las fichas existentes quedan sin dominio.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("ficha", sa.Column("dominio", sa.String(20)), schema="ia")


def downgrade() -> None:
    op.drop_column("ficha", "dominio", schema="ia")
