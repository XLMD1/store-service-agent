"""Optional single-use recovery secret for existing and new owners."""
from alembic import op
import sqlalchemy as sa

revision = '0033_owner_recovery'
down_revision = '0032_lan'


def upgrade():
    op.add_column('users', sa.Column('recovery_hash', sa.String(256), nullable=True))


def downgrade():
    op.drop_column('users', 'recovery_hash')
