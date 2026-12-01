from pathlib import Path

import pytest

from app.core.config import get_settings
from app.services.object_storage import ObjectStorage


@pytest.fixture(autouse=True)
def clear_settings_cache():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_local_storage_paths_are_unchanged(monkeypatch, tmp_path):
    monkeypatch.setenv("COS_ENABLED", "false")
    storage = ObjectStorage()

    local_path = str(tmp_path / "source.jpg")
    assert storage.local_image_path("image-1", "source.jpg", local_path) == local_path
    assert storage.local_thumbnail_path("image-1").endswith("thumbnails/image-1.jpg")


def test_cos_path_layout(monkeypatch):
    monkeypatch.setenv("COS_ENABLED", "true")
    monkeypatch.setenv("COS_SECRET_ID", "test-id")
    monkeypatch.setenv("COS_SECRET_KEY", "test-key")
    monkeypatch.setenv("COS_BUCKET", "example-123")
    monkeypatch.setenv("COS_PREFIX", "ecolens")
    storage = ObjectStorage()

    key = storage.original_key("task-1", "image-1", "photo.jpg")
    assert key == "ecolens/originals/task-1/image-1_photo.jpg"
    assert storage.remote_path(key) == "cos://example-123/" + key
    assert storage._parse_remote_path(storage.remote_path(key)) == ("example-123", key)


def test_cos_download_uses_sdk_destination_argument(monkeypatch, tmp_path):
    monkeypatch.setenv("COS_ENABLED", "true")
    monkeypatch.setenv("COS_SECRET_ID", "test-id")
    monkeypatch.setenv("COS_SECRET_KEY", "test-key")
    monkeypatch.setenv("COS_BUCKET", "example-123")
    monkeypatch.setenv("IMAGE_CACHE_DIR", str(tmp_path / "cache"))
    storage = ObjectStorage()

    class FakeClient:
        def download_file(self, *, Bucket, Key, DestFilePath):
            assert Bucket == "example-123"
            assert Key == "ecolens/originals/task/image_photo.jpg"
            Path(DestFilePath).write_bytes(b"image")

    storage._client = FakeClient()
    path = storage.local_image_path(
        "image", "photo.jpg", "cos://example-123/ecolens/originals/task/image_photo.jpg"
    )
    assert Path(path).read_bytes() == b"image"


def test_cos_presigned_upload_url_uses_put(monkeypatch):
    monkeypatch.setenv("COS_ENABLED", "true")
    monkeypatch.setenv("COS_SECRET_ID", "test-id")
    monkeypatch.setenv("COS_SECRET_KEY", "test-key")
    monkeypatch.setenv("COS_BUCKET", "example-123")
    storage = ObjectStorage()

    class FakeClient:
        def get_presigned_url(self, **kwargs):
            assert kwargs == {
                "Bucket": "example-123",
                "Key": "ecolens/originals/task/image_photo.jpg",
                "Method": "PUT",
                "Headers": {"x-cos-acl": "private"},
                "Expired": 900,
            }
            return "https://cos.example/upload"

    storage._client = FakeClient()
    assert (
        storage.presigned_upload_url("ecolens/originals/task/image_photo.jpg")
        == "https://cos.example/upload"
    )


@pytest.mark.parametrize("thumbnail", [False, True])
def test_upload_works_without_bucket_list_permission(monkeypatch, tmp_path, thumbnail):
    monkeypatch.setenv("COS_ENABLED", "true")
    monkeypatch.setenv("COS_SECRET_ID", "test-id")
    monkeypatch.setenv("COS_SECRET_KEY", "test-key")
    monkeypatch.setenv("COS_BUCKET", "example-123")
    storage = ObjectStorage()
    source = tmp_path / "image.jpg"
    source.write_bytes(b"original-image-with-exif")
    calls = []

    class ObjectOnlyClient:
        def upload_file(self, **kwargs):
            raise PermissionError("bucket ListMultipartUploads is denied")

        def put_object(self, **kwargs):
            assert kwargs["ACL"] == "private"
            assert kwargs["Bucket"] == "example-123"
            assert kwargs["Body"].read() == source.read_bytes()
            calls.append(kwargs["Key"])

    storage._client = ObjectOnlyClient()
    if thumbnail:
        storage.upload_thumbnail(str(source), "image-1")
        assert calls == [storage.thumbnail_key("image-1")]
    else:
        result = storage.upload_original(str(source), "task-1", "image-1", "image.jpg")
        assert result == storage.remote_path(calls[0])
    assert len(calls) == 1
