"""Optional internal note to distinguish customers with the same name."""
from alembic import op
import sqlalchemy as sa

revision = '0028_customer_note'
down_revision = '0027_billing'


def upgrade():
    op.add_column('customers', sa.Column('note', sa.String(200), nullable=True))


def downgrade():
    op.drop_column('customers', 'note')
