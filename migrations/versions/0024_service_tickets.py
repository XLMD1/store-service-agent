"""Track service visits independently of payment and archived records."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = '0024_service_tickets'
down_revision = '0023_repair_cases'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('service_tickets',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('record_id', sa.String(36), sa.ForeignKey('service_records.id'), nullable=False, unique=True),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('request_id', sa.String(36), nullable=False),
        sa.Column('fingerprint', sa.String(64), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('state', sa.String(20), nullable=False),
        sa.Column('device', sa.String(100)),
        sa.Column('due', sa.Date()),
        sa.Column('callback', sa.Date()),
        sa.Column('current_work', sa.String(36), sa.ForeignKey('work_orders.id')),
        sa.Column('events', JSONB, nullable=False),
        sa.UniqueConstraint('actor_id', 'request_id'),
        sa.CheckConstraint("state in ('new','scheduled','working','parts','done')"))
    op.create_index('ix_ticket_created', 'service_tickets', ['created_at'])


def downgrade():
    op.drop_table('service_tickets')
