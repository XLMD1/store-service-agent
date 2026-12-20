"""Customer journal and split technician settlements."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = '0027_billing'
down_revision = '0026_customer_links'


def states(pending, approved):
    op.drop_constraint('ck_worker_fee_state_amount', 'worker_fees', type_='check')
    op.create_check_constraint('ck_worker_fee_state_amount', 'worker_fees',
        f"(state IN ({pending}) AND confirmed_cents IS NULL) OR "
        f"(state IN ({approved}) AND confirmed_cents IS NOT NULL AND confirmed_cents >= 0)")


def upgrade():
    states("'assigned','review','returned','cancelled'", "'payable','deducted','paid','mixed','free'")
    op.create_table('billing_entries',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('customer_id', sa.String(36), sa.ForeignKey('customers.id'), index=True),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('kind', sa.String(20), nullable=False),
        sa.Column('day', sa.Date, nullable=False, index=True),
        sa.Column('amount', sa.Integer, nullable=False),
        sa.Column('details', JSONB(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False))


def downgrade():
    bind = op.get_bind()
    bind.execute(sa.text('LOCK TABLE billing_entries, worker_fees IN ACCESS EXCLUSIVE MODE'))
    if bind.scalar(sa.text("""SELECT EXISTS(SELECT FROM billing_entries) OR EXISTS(
            SELECT FROM worker_fees WHERE state IN ('returned','cancelled','mixed','free')
            OR settlement ? 'parts')""")):
        raise RuntimeError('Billing history requires M8')
    states("'assigned','review'", "'payable','deducted','paid'")
    op.drop_table('billing_entries')
