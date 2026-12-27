"""Keep archived customer identities and all historical references."""
from alembic import op
import sqlalchemy as sa

revision = '0031_customer_archive'
down_revision = '0030_supplier_entries'


def upgrade():
    op.add_column('customers', sa.Column('archived', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column('customers', 'archived')
