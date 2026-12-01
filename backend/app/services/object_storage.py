"""COS 为主、本地缓存为辅的图片存储。

历史图片的 ``storage_path`` 仍是本地路径；新图片在启用 COS 后记录为
``cos://<bucket>/<key>``。调用方始终通过本服务取得可供 Pillow/YOLO 使用的
本地文件，避免将长期 COS 密钥暴露给浏览器。
"""

import os
from pathlib import Path

from app.core.config import get_settings


class ObjectStorage:
    def __init__(self):
        self.settings = get_settings()
        self.enabled = self.settings.COS_ENABLED
        self._client = None

    def _cos_client(self):
        if not self.enabled:
            raise RuntimeError("COS 未启用")
        if self._client is None:
            from qcloud_cos import CosConfig, CosS3Client

            config = CosConfig(
                Region=self.settings.COS_REGION,
                SecretId=self.settings.COS_SECRET_ID,
                SecretKey=self.settings.COS_SECRET_KEY,
                Scheme="https",
            )
            self._client = CosS3Client(config)
        return self._client

    def _key(self, suffix: str) -> str:
        prefix = self.settings.COS_PREFIX.strip("/")
        return f"{prefix}/{suffix.lstrip('/')}" if prefix else suffix.lstrip("/")

    def original_key(self, task_id: str, image_id: str, filename: str) -> str:
        return self._key(f"originals/{task_id}/{image_id}_{filename}")

    def thumbnail_key(self, image_id: str) -> str:
        return self._key(f"thumbnails/{image_id}.jpg")

    def remote_path(self, key: str) -> str:
        return f"cos://{self.settings.COS_BUCKET}/{key}"

    @staticmethod
    def is_remote(path: str) -> bool:
        return path.startswith("cos://")

    def _parse_remote_path(self, path: str) -> tuple[str, str]:
        bucket_and_key = path.removeprefix("cos://")
        bucket, separator, key = bucket_and_key.partition("/")
        if not separator or not key:
            raise ValueError(f"无效 COS 路径: {path}")
        if bucket != self.settings.COS_BUCKET:
            raise ValueError("图片所属存储桶与当前 COS_BUCKET 不一致")
        return bucket, key

    @staticmethod
    def _download_atomic(download, destination: Path) -> str:
        destination.parent.mkdir(exist_ok=True, parents=True)
        temporary = destination.with_name(f"{destination.name}.tmp")
        try:
            download(str(temporary))
            temporary.replace(destination)
        finally:
            if temporary.exists():
                temporary.unlink()
        return str(destination)

    def upload_original(self, local_path: str, task_id: str, image_id: str, filename: str) -> str:
        key = self.original_key(task_id, image_id, filename)
        # 文件大小已受上传校验限制，直接 PUT 避免 SDK 查询桶级分片列表权限。
        with open(local_path, "rb") as body:
            self._cos_client().put_object(
                Bucket=self.settings.COS_BUCKET,
                Key=key,
                Body=body,
                ACL="private",
            )
        return self.remote_path(key)

    def upload_thumbnail(self, local_path: str, image_id: str) -> None:
        with open(local_path, "rb") as body:
            self._cos_client().put_object(
                Bucket=self.settings.COS_BUCKET,
                Key=self.thumbnail_key(image_id),
                Body=body,
                ACL="private",
            )

    def presigned_upload_url(self, key: str, expires_in: int = 900) -> str:
        """为浏览器签发仅能 PUT 一个指定对象的短时 URL。"""
        if not self.enabled:
            raise RuntimeError("COS 未启用")
        return self._cos_client().get_presigned_url(
            Bucket=self.settings.COS_BUCKET,
            Key=key,
            Method="PUT",
            Headers={"x-cos-acl": "private"},
            Expired=expires_in,
        )

    def head_original(self, task_id: str, image_id: str, filename: str) -> dict:
        """确认浏览器已将指定原图上传到预期对象路径。"""
        return self._cos_client().head_object(
            Bucket=self.settings.COS_BUCKET,
            Key=self.original_key(task_id, image_id, filename),
        )

    def local_image_path(self, image_id: str, filename: str, storage_path: str) -> str:
        if not self.is_remote(storage_path):
            return storage_path
        extension = Path(filename).suffix or ".img"
        destination = Path(self.settings.IMAGE_CACHE_DIR) / "originals" / f"{image_id}{extension}"
        if destination.exists():
            return str(destination)
        bucket, key = self._parse_remote_path(storage_path)
        return self._download_atomic(
            lambda temporary: self._cos_client().download_file(
                Bucket=bucket, Key=key, DestFilePath=temporary
            ),
            destination,
        )

    def local_thumbnail_path(self, image_id: str) -> str:
        destination = Path(self.settings.THUMBNAIL_DIR) / f"{image_id}.jpg"
        if destination.exists() or not self.enabled:
            return str(destination)
        return self._download_atomic(
            lambda temporary: self._cos_client().download_file(
                Bucket=self.settings.COS_BUCKET,
                Key=self.thumbnail_key(image_id),
                DestFilePath=temporary,
            ),
            destination,
        )

    def delete_remote(self, storage_path: str) -> None:
        if not self.is_remote(storage_path):
            return
        bucket, key = self._parse_remote_path(storage_path)
        self._cos_client().delete_object(Bucket=bucket, Key=key)
