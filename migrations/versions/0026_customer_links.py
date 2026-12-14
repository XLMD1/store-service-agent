"""Explicit inventory customer association for a service address."""
import sqlalchemy as sa
from alembic import op

revision = '0026_customer_links'
down_revision = '0025_ticket_kind'


def upgrade():
    op.create_table('service_customer_links',
        sa.Column('contact_id', sa.String(36), sa.ForeignKey('service_contacts.id'), primary_key=True),
        sa.Column('customer_id', sa.String(36), sa.ForeignKey('customers.id'), nullable=False, index=True),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False))


def downgrade():
    op.drop_table('service_customer_links')
