from datetime import date, datetime
from zoneinfo import ZoneInfo


def completion_date(events):
    """Return the effective work day and whether only the confirmation timestamp is known."""
    for event in reversed(events):
        if event['action'] in ('done', 'correct_completion'):
            if event.get('completed_on'):
                return date.fromisoformat(event['completed_on']), False
            return datetime.fromisoformat(event['at']).astimezone(ZoneInfo('Asia/Shanghai')).date(), True
    return None, False
