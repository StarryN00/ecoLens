"""Word 报告里的时间按北京时间显示。"""

from datetime import datetime, timedelta, timezone

from app.services.docx_report import _fmt_dt


def test_naive_database_time_is_treated_as_utc():
    # 数据库存的是 UTC：2026-12-08 09:21 UTC = 北京时间 17:21
    assert _fmt_dt(datetime(2026, 12, 8, 9, 21, 56)) == "2026-12-08 17:21"


def test_crosses_midnight_into_next_day():
    assert _fmt_dt(datetime(2026, 11, 2, 18, 30)) == "2026-11-03 02:30"


def test_aware_time_is_converted():
    shanghai = timezone(timedelta(hours=8))
    assert _fmt_dt(datetime(2026, 12, 8, 17, 21, tzinfo=shanghai)) == "2026-12-08 17:21"


def test_empty_value():
    assert _fmt_dt(None) == "—"
