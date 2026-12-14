"""Existing service tickets are repair jobs."""
import sqlalchemy as sa
from alembic import op

revision = '0025_ticket_kind'
down_revision = '0024_service_tickets'


def upgrade():
    op.add_column('service_tickets', sa.Column('kind', sa.String(20), nullable=False, server_default='repair'))
    op.create_check_constraint('ticket_kind', 'service_tickets', "kind in ('installation', 'repair')")


def downgrade():
    op.drop_constraint('ticket_kind', 'service_tickets', type_='check')
    op.drop_column('service_tickets', 'kind')
