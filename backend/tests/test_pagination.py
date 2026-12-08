"""翻页测试：固定排序下不漏、不重复，total 是总数而不是当前页条数。"""

import uuid
from datetime import datetime

import pytest
from sqlalchemy import select

from app.core.database import SyncSessionLocal
from app.core.security import hash_password
from app.models import InspectionTask, UniqueNest, User

NEST_COUNT = 73


@pytest.fixture()
def task_with_nests(client, auth_headers, town_region_id):
    """一个有 73 个虫巢的任务。按倒序写入，并让部分编号重复。"""
    resp = client.post(
        "/api/v1/tasks/",
        json={
            "task_name": "翻页测试",
            "area_name": "测试区域",
            "operator": "测试员",
            "region_id": town_region_id,
        },
        headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    task_id = resp.json()["id"]
    with SyncSessionLocal() as db:
        for i in reversed(range(NEST_COUNT)):
            db.add(
                UniqueNest(
                    task_id=task_id,
                    nest_code=f"NEST-{i // 2:03d}",
                    latitude=31.0,
                    longitude=121.0,
                    severity="severe" if i < 60 else "light",
                    confidence=0.9,
                )
            )
        db.commit()
    return task_id


def _fetch_all(client, url, headers, limit, **params):
    """按 limit 一直取到最后一页，返回 (全部条目, 每页的 total)。"""
    items, totals = [], []
    while True:
        resp = client.get(
            url,
            params={"skip": len(items), "limit": limit, **params},
            headers=headers,
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        items.extend(body["items"])
        totals.append(body["total"])
        if len(body["items"]) < limit:
            return items, totals


@pytest.mark.parametrize("limit", [10, 50, NEST_COUNT, 500])
def test_nests_paging_is_complete_and_stable(
    client, auth_headers, task_with_nests, limit
):
    items, totals = _fetch_all(
        client, f"/api/v1/tasks/{task_with_nests}/nests", auth_headers, limit
    )

    assert len({item["id"] for item in items}) == len(items) == NEST_COUNT
    assert set(totals) == {NEST_COUNT}
    keys = [(item["nest_code"], item["id"]) for item in items]
    assert keys == sorted(keys)


@pytest.mark.parametrize("limit", [10, 60, 500])
def test_nests_total_follows_severity_filter(
    client, auth_headers, task_with_nests, limit
):
    items, totals = _fetch_all(
        client,
        f"/api/v1/tasks/{task_with_nests}/nests",
        auth_headers,
        limit,
        severity="severe",
    )

    assert len({item["id"] for item in items}) == len(items) == 60
    assert {item["severity"] for item in items} == {"severe"}
    assert set(totals) == {60}


def test_nests_default_page_reports_full_total(
    client, auth_headers, task_with_nests
):
    body = client.get(
        f"/api/v1/tasks/{task_with_nests}/nests", headers=auth_headers
    ).json()
    assert len(body["items"]) == 50
    assert body["total"] == NEST_COUNT


def test_tasks_with_same_created_at_are_ordered_by_id(
    client, auth_headers, unique_user
):
    with SyncSessionLocal() as db:
        owner = db.execute(
            select(User).where(User.username == unique_user["username"])
        ).scalar_one()
        for i in range(25):
            db.add(
                InspectionTask(
                    task_name=f"同一时间 {i}",
                    owner_id=owner.id,
                    created_at=datetime(2026, 1, 1),
                )
            )
        db.commit()

    ids = []
    while True:
        page = client.get(
            "/api/v1/tasks/",
            params={"skip": len(ids), "limit": 10},
            headers=auth_headers,
        ).json()["items"]
        ids.extend(item["id"] for item in page)
        if len(page) < 10:
            break

    assert len(set(ids)) == 25
    assert ids == sorted(ids)


def test_users_with_same_created_at_are_ordered_by_id(
    client, admin_auth_headers
):
    created_at = datetime(2001, 1, 1)
    prefix = f"page_{uuid.uuid4().hex[:8]}"
    password_hash = hash_password("Passw0rd!")
    with SyncSessionLocal() as db:
        for i in range(55):
            db.add(
                User(
                    username=f"{prefix}_{i}",
                    hashed_password=password_hash,
                    created_at=created_at,
                )
            )
        db.commit()

    items, totals = _fetch_all(
        client, "/api/v1/admin/users", admin_auth_headers, 20
    )
    assert len({item["id"] for item in items}) == len(items)
    assert set(totals) == {len(items)}
    ids = [i["id"] for i in items if i["username"].startswith(prefix)]
    assert len(ids) == 55
    assert ids == sorted(ids)
