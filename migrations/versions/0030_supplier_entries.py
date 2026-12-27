"""Append-only supplier settlement history for confirmed inbound documents."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = '0030_supplier_entries'
down_revision = '0029_sale_orders'


def upgrade():
    op.create_table('supplier_entries',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('document_id', sa.String(36), sa.ForeignKey('inventory_documents.id'), nullable=False),
        sa.Column('sequence', sa.Integer(), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('details', JSONB(), nullable=False),
        sa.UniqueConstraint('document_id', 'sequence'))


def downgrade():
    op.drop_table('supplier_entries')
