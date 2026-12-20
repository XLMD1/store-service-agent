"""Customer orders and confirmed deliveries."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = '0029_sale_orders'
down_revision = '0028_customer_note'


def upgrade():
    op.create_table('sale_orders',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('customer_id', sa.String(36), sa.ForeignKey('customers.id'), nullable=False, index=True),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('mode', sa.String(12), nullable=False),
        sa.Column('fingerprint', sa.String(64), nullable=False),
        sa.Column('note', sa.String(500), nullable=False),
        sa.Column('lines', JSONB, nullable=False),
        sa.Column('events', JSONB, nullable=False))


def downgrade():
    op.drop_table('sale_orders')
