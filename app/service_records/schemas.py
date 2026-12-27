import re
from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.sources.schemas import check_text


ReviewField = Literal['customer_name', 'phone', 'address', 'problem', 'model', 'error_code',
                      'repair_date', 'treatment', 'parts', 'result']
DATE_FORMATS = {
    'year': (r'[0-9]{4}', '-01-01'),
    'month': (r'[0-9]{4}-[0-9]{2}', '-01'),
    'day': (r'[0-9]{4}-[0-9]{2}-[0-9]{2}', ''),
}


class DraftFields(BaseModel):
    model_config = ConfigDict(extra='forbid')

    customer_name: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=500)
    problem: str | None = Field(default=None, max_length=4000)
    model: str | None = Field(default=None, max_length=100)
    error_code: str | None = Field(default=None, max_length=100)
    repair_date: str | None = Field(default=None, max_length=10)
    repair_date_precision: Literal['unknown', 'year', 'month', 'day'] = 'unknown'
    treatment: str | None = Field(default=None, max_length=4000)
    parts: str | None = Field(default=None, max_length=4000)
    result: str | None = Field(default=None, max_length=4000)
    uncertain_fields: list[ReviewField] = Field(default_factory=list, max_length=10)

    @field_validator('customer_name', 'phone', 'address', 'problem', 'model', 'error_code',
                     'treatment', 'parts', 'result')
    @classmethod
    def validate_text(cls, value):
        if value is not None:
            check_text(value)
        return value

    @model_validator(mode='after')
    def validate_date(self):
        if self.repair_date_precision == 'unknown':
            if self.repair_date is not None:
                raise ValueError('Unknown repair date must be empty')
        else:
            pattern, suffix = DATE_FORMATS[self.repair_date_precision]
            if self.repair_date is None or not re.fullmatch(pattern, self.repair_date):
                raise ValueError('Repair date must match its precision')
            date.fromisoformat(self.repair_date + suffix)
        return self


class DraftInput(BaseModel):
    model_config = ConfigDict(extra='forbid')

    fields: DraftFields


class DraftCreate(DraftInput):
    request_id: UUID


class DraftUpdate(DraftInput):
    version: int = Field(ge=1, strict=True)


class ArchivePreview(BaseModel):
    model_config = ConfigDict(extra='forbid')

    version: int = Field(ge=1, strict=True)
    contact_id: UUID | None = None
    work_kind: Literal['repair', 'installation', 'other'] | None = None
    create_new: bool = Field(default=False, strict=True)

    @model_validator(mode='after')
    def exactly_one_association(self):
        if (self.contact_id is not None) == self.create_new:
            raise ValueError('Choose one existing contact or explicitly create one')
        return self


class ArchiveConfirm(BaseModel):
    model_config = ConfigDict(extra='forbid')

    operation_id: UUID
    confirmed: bool = Field(strict=True)

    @field_validator('confirmed')
    @classmethod
    def explicit_confirmation(cls, value):
        if not value:
            raise ValueError('Explicit confirmation is required')
        return value


class CustomerArchiveConfirm(ArchiveConfirm):
    customer_id: UUID | None = None
    create_customer: bool = Field(default=False, strict=True)

    @model_validator(mode='after')
    def one_customer_action(self):
        if self.customer_id and self.create_customer:
            raise ValueError('Choose only one customer action')
        return self


class ArchiveSearch(BaseModel):
    model_config = ConfigDict(extra='forbid')

    q: str = Field(min_length=1, max_length=500)
    offset: int = Field(default=0, ge=0, strict=True)


class DirectorySearch(BaseModel):
    voided: bool | None = Field(default=None, strict=True)
    model: str = Field(default='', max_length=100)
    error_code: str = Field(default='', max_length=100)
    kind: Literal['repair', 'installation', 'other'] | None = None
    model_config = ConfigDict(extra='forbid')
    q: str = Field(default='', max_length=500)
    offset: int = Field(default=0, ge=0, strict=True)
    repair_date: date | None = None
    worker_name: str = Field(default='', max_length=100)
    mine: bool = False


class SupplementConfirm(ArchiveConfirm):
    version: int = Field(ge=1, strict=True)
    result: str = Field(min_length=1, max_length=4000)
    source_id: UUID

    @field_validator('result')
    @classmethod
    def checked_result(cls, value):
        check_text(value)
        if not value.strip():
            raise ValueError('Supplement result is empty')
        return value.strip()


CorrectionField = Literal['problem', 'model', 'error_code', 'repair_date', 'repair_date_precision',
                          'treatment', 'parts', 'result']


class RevisionConfirm(ArchiveConfirm):
    version: int = Field(ge=1, strict=True)
    kind: Literal['correct', 'void']
    reason: str = Field(min_length=1, max_length=500)
    changes: dict[CorrectionField, str | None] = Field(default_factory=dict)

    @field_validator('reason')
    @classmethod
    def checked_reason(cls, value):
        check_text(value)
        if not value.strip():
            raise ValueError('A reason is required')
        return value.strip()

    @model_validator(mode='after')
    def check_kind(self):
        if (self.kind == 'correct') != bool(self.changes):
            raise ValueError('A field change is required for a correction')
        return self
