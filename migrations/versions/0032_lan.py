"""Separate approved browser credentials from store sessions."""
from alembic import op
import sqlalchemy as sa

revision = '0032_lan'
down_revision = '0031_customer_archive'


def upgrade():
    op.create_table('lan_devices',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('user_id', sa.String(36), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('token_hash', sa.String(64), nullable=False, unique=True),
        sa.Column('code_hash', sa.String(256)),
        sa.Column('label', sa.String(40), nullable=False),
        sa.Column('state', sa.String(16), nullable=False),
        sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('created', sa.DateTime(timezone=True), nullable=False))
    op.add_column('auth_sessions', sa.Column('device_id', sa.String(36), sa.ForeignKey('lan_devices.id')))
    op.add_column('users', sa.Column('remember_days', sa.Integer(), nullable=False, server_default='7'))
    op.add_column('users', sa.Column('draft_key', sa.String(64)))


def downgrade():
    op.drop_column('users', 'draft_key')
    op.drop_column('users', 'remember_days')
    op.drop_column('auth_sessions', 'device_id')
    op.drop_table('lan_devices')
