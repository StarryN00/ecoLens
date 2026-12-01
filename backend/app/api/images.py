import os
import asyncio
import logging
from pathlib import Path
from typing import List
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_owned_image, get_owned_task
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models import Image, ImageDetection, InspectionTask
from app.services.upload_service import (
    MAX_BATCH_SIZE,
    MAX_FILES_PER_BATCH,
    UploadService,
    validate_upload_metadata,
)
from app.services.upload_service import create_thumbnail
from app.services.object_storage import ObjectStorage

router = APIRouter(
    prefix="/api/v1",
    tags=["images"],
    dependencies=[Depends(get_current_user)],
)
logger = logging.getLogger(__name__)

DIRECT_UPLOAD_EXPIRES_SECONDS = 15 * 60


class DirectUploadItem(BaseModel):
    filename: str = Field(max_length=500)
    content_type: str
    size: int = Field(gt=0)


class DirectUploadRequest(BaseModel):
    images: List[DirectUploadItem] = Field(min_length=1, max_length=MAX_FILES_PER_BATCH)


class DirectUploadCompleteItem(DirectUploadItem):
    id: UUID


class DirectUploadCompleteRequest(BaseModel):
    images: List[DirectUploadCompleteItem] = Field(
        min_length=1, max_length=MAX_FILES_PER_BATCH
    )


def _annotated_cache_path(image_id: str, max_width: int) -> Path:
    settings = get_settings()
    return Path(settings.THUMBNAIL_DIR) / f"annotated_{image_id}_{max_width}.jpg"


def _is_annotated_cache_fresh(cache_path: Path, img: Image, detections) -> bool:
    if not cache_path.exists():
        return False

    cache_mtime = cache_path.stat().st_mtime
    try:
        original_path = ObjectStorage().local_image_path(
            str(img.id), img.filename, img.storage_path
        )
        if cache_mtime < Path(original_path).stat().st_mtime:
            return False
    except FileNotFoundError:
        # If the original is gone but a cached preview exists, serving it is
        # still cheaper and more useful than failing the list thumbnail.
        return True

    for det in detections:
        if det.created_at and cache_mtime < det.created_at.timestamp():
            return False
    return True


def _write_annotated_cache(cache_path: Path, jpeg_bytes: bytes) -> None:
    cache_path.parent.mkdir(exist_ok=True, parents=True)
    tmp_path = cache_path.with_name(f"{cache_path.name}.tmp")
    tmp_path.write_bytes(jpeg_bytes)
    tmp_path.replace(cache_path)


def _ensure_task_can_accept_images(task: InspectionTask) -> None:
    if task.status == "processing" or (
        task.status == "uploading" and (task.total_images or 0) > 0
    ):
        raise HTTPException(
            status_code=409,
            detail="任务正在处理图片，请等待当前处理完成后再追加上传",
        )


@router.post("/tasks/{task_id}/images/direct-upload")
async def create_direct_upload_urls(
    payload: DirectUploadRequest,
    task: InspectionTask = Depends(get_owned_task),
):
    """签发浏览器直传 COS 的短时 PUT 地址，不传递任何 COS 长期密钥。"""
    _ensure_task_can_accept_images(task)
    storage = ObjectStorage()
    if not storage.enabled:
        raise HTTPException(status_code=409, detail="当前环境未启用 COS 直传")

    total_size = sum(item.size for item in payload.images)
    if total_size > MAX_BATCH_SIZE:
        raise HTTPException(status_code=413, detail="批次总大小超过 2GB 限制")

    uploads = []
    for item in payload.images:
        safe_filename = validate_upload_metadata(
            item.filename, item.content_type, item.size
        )
        image_id = uuid4()
        key = storage.original_key(str(task.id), str(image_id), safe_filename)
        uploads.append(
            {
                "id": str(image_id),
                "filename": safe_filename,
                "content_type": item.content_type.lower(),
                "size": item.size,
                "headers": {"x-cos-acl": "private"},
                "url": storage.presigned_upload_url(
                    key, DIRECT_UPLOAD_EXPIRES_SECONDS
                ),
            }
        )

    logger.info("已签发 COS 直传地址: task_id=%s, images=%s", task.id, len(uploads))
    return {"uploads": uploads, "expires_in": DIRECT_UPLOAD_EXPIRES_SECONDS}


@router.post("/tasks/{task_id}/images/direct-upload/complete")
async def complete_direct_upload(
    payload: DirectUploadCompleteRequest,
    task: InspectionTask = Depends(get_owned_task),
    db: AsyncSession = Depends(get_db),
):
    """校验 COS 对象存在和大小后入库，再交给 Celery 做图片处理。"""
    _ensure_task_can_accept_images(task)
    if len({item.id for item in payload.images}) != len(payload.images):
        raise HTTPException(status_code=400, detail="上传图片 ID 不能重复")
    if sum(item.size for item in payload.images) > MAX_BATCH_SIZE:
        raise HTTPException(status_code=413, detail="批次总大小超过 2GB 限制")

    storage = ObjectStorage()
    if not storage.enabled:
        raise HTTPException(status_code=409, detail="当前环境未启用 COS 直传")

    records = []
    for item in payload.images:
        safe_filename = validate_upload_metadata(
            item.filename, item.content_type, item.size
        )
        try:
            metadata = await asyncio.to_thread(
                storage.head_original, str(task.id), str(item.id), safe_filename
            )
        except Exception as exc:
            logger.warning(
                "COS 直传确认失败: task_id=%s, image_id=%s, error=%s",
                task.id,
                item.id,
                exc,
            )
            raise HTTPException(status_code=400, detail=f"COS 中找不到已上传图片: {safe_filename}")

        content_length = int(metadata.get("Content-Length", 0))
        if content_length != item.size:
            raise HTTPException(
                status_code=400,
                detail=f"COS 图片大小校验失败: {safe_filename}",
            )
        records.append((item, safe_filename))

    ids = [str(item.id) for item, _ in records]
    existing = await db.execute(select(Image.id).where(Image.id.in_(ids)))
    if existing.scalars().first() is not None:
        raise HTTPException(status_code=409, detail="这批图片已经确认入库，请勿重复提交")

    for item, safe_filename in records:
        key = storage.original_key(str(task.id), str(item.id), safe_filename)
        db.add(
            Image(
                id=str(item.id),
                task_id=str(task.id),
                filename=safe_filename,
                storage_path=storage.remote_path(key),
            )
        )

    task.total_images = (task.total_images or 0) + len(records)
    task.status = "processing"
    await db.commit()

    from app.tasks.inference_tasks import trigger_task_processing

    trigger_task_processing.delay(str(task.id), ids)
    logger.info("COS 直传已确认并入队: task_id=%s, images=%s", task.id, len(ids))
    return {"task_id": str(task.id), "uploaded": len(ids), "image_ids": ids}


@router.post("/tasks/{task_id}/images")
async def upload_images(
    files: List[UploadFile] = File(...),
    task: InspectionTask = Depends(get_owned_task),
    db: AsyncSession = Depends(get_db),
):
    """批量上传图片（上传完成后自动触发AI处理）。

    ownership：通过 get_owned_task 校验，无权访问的非 owner 看到 404
    "任务不存在"，与不存在共用同一响应（防资源枚举）。
    """
    _ensure_task_can_accept_images(task)

    service = UploadService(db)
    results = await service.upload_images(str(task.id), files)

    # commit 已经发生在 upload_images 内部；把入库后的真实 image_id 列表
    # 显式传给 trigger_task_processing，worker 端不再 SELECT Image 表
    # （避免上传/触发之间的事务窗口里看到旧 total_images）。见 #6。
    if results:
        from app.tasks.inference_tasks import trigger_task_processing

        image_ids = [str(img["id"]) for img in results]
        trigger_task_processing.delay(str(task.id), image_ids)

    return {
        "task_id": str(task.id),
        "uploaded": len(results),
        "images": [
            {
                "id": str(img["id"]),
                "filename": img["filename"],
                "has_gps": img["has_gps"],
                "latitude": img["latitude"],
                "longitude": img["longitude"],
            }
            for img in results
        ],
    }


@router.get("/tasks/{task_id}/images")
async def list_task_images(
    skip: int = 0,
    limit: int = 50,
    task: InspectionTask = Depends(get_owned_task),
    db: AsyncSession = Depends(get_db),
):
    """查询任务图片列表（包含检测结果）。ownership 已校验。"""
    service = UploadService(db)
    # 使用字符串ID查询
    images = await service.list_images(str(task.id), skip, limit)

    # 获取所有图片的检测结果
    image_ids = [str(img.id) for img in images]
    detection_result = await db.execute(
        select(ImageDetection).where(ImageDetection.image_id.in_(image_ids))
    )
    detections = detection_result.scalars().all()

    # 构建检测结果字典
    detection_map = {}
    for det in detections:
        detection_map[str(det.image_id)] = {
            "has_camphor_tree": det.has_camphor_tree,
            "has_nest": det.has_nest,
            "nest_count": det.nest_count,
            "max_severity": det.max_severity,
        }

    return {
        "items": [
            {
                "id": str(img.id),
                "filename": img.filename,
                "has_gps": img.has_gps,
                "latitude": img.latitude,
                "longitude": img.longitude,
                "altitude": img.altitude,
                "capture_time": img.capture_time,
                "created_at": img.created_at,
                "detection": detection_map.get(str(img.id)),
            }
            for img in images
        ]
    }


@router.get("/images/{image_id}")
async def get_image_file(
    img: Image = Depends(get_owned_image),
    max_width: int = 2560,
):
    """获取图片。ownership 通过 get_owned_image 校验。

    T3 图片压缩：**默认**返回宽度上限 2560px 的高质量预览版（JPEG quality≈90），
    无人机原图常达 10-20MB，压缩后通常 200-800KB，前端加载快一个数量级。
    - `max_width=0`：返回未压缩原图（"查看原图"用）
    - `max_width>0`：宽度超过该值才缩放，否则直接发原文件省一次重编码
    - `max_width<0`：拒绝（400），防止 resize 计算出非法尺寸导致 500

    用 inline 而非 attachment：浏览器 / antd Image / blob URL 流程都把它
    当成图片直接渲染。
    """
    import io
    from fastapi.responses import FileResponse, StreamingResponse
    from PIL import Image as PILImage

    if max_width < 0:
        raise HTTPException(status_code=400, detail="max_width 不能为负数")

    image_path = ObjectStorage().local_image_path(
        str(img.id), img.filename, img.storage_path
    )
    if not os.path.exists(image_path):
        raise HTTPException(status_code=404, detail="图片文件不存在")

    def _original():
        return FileResponse(
            image_path,
            filename=img.filename,
            content_disposition_type="inline",
        )

    # 显式要原图
    if max_width == 0:
        return _original()

    pil = PILImage.open(image_path)
    # 原图本就不超过上限 → 直接发原文件，避免无谓重编码
    if pil.width <= max_width:
        return _original()

    # 等比缩放到 max_width 宽 + JPEG 压缩
    ratio = max_width / pil.width
    pil = pil.convert("RGB").resize(
        (max_width, max(1, int(pil.height * ratio))), PILImage.LANCZOS
    )
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", quality=90, subsampling=0, optimize=True)
    buf.seek(0)
    return StreamingResponse(buf, media_type="image/jpeg")


@router.get("/images/{image_id}/info")
async def get_image_info(img: Image = Depends(get_owned_image)):
    """查询单张图片详情。ownership 已校验。"""
    return {
        "id": str(img.id),
        "task_id": str(img.task_id),
        "filename": img.filename,
        "storage_path": img.storage_path,
        "has_gps": img.has_gps,
        "latitude": img.latitude,
        "longitude": img.longitude,
        "altitude": img.altitude,
        "focal_length": img.focal_length,
        "sensor_width": img.sensor_width,
        "image_width": img.image_width,
        "image_height": img.image_height,
        "capture_time": img.capture_time,
    }


@router.get("/images/{image_id}/thumbnail")
async def get_image_thumbnail(img: Image = Depends(get_owned_image)):
    """获取图片缩略图；历史缺失项按需补生成，避免回退传输原图。"""
    from fastapi.responses import FileResponse

    storage = ObjectStorage()
    thumbnail_path = storage.local_thumbnail_path(str(img.id))
    image_path = storage.local_image_path(str(img.id), img.filename, img.storage_path)
    if not os.path.exists(thumbnail_path) and os.path.exists(image_path):
        create_thumbnail(image_path, thumbnail_path)
        if storage.enabled:
            storage.upload_thumbnail(thumbnail_path, str(img.id))

    if os.path.exists(thumbnail_path):
        return FileResponse(
            thumbnail_path,
            filename=f"thumb_{img.filename}",
            content_disposition_type="inline",
            media_type="image/jpeg",
            headers={"Cache-Control": "private, max-age=86400, immutable"},
        )

    # 缩略图不存在，返回原图
    if os.path.exists(image_path):
        return FileResponse(
            image_path,
            filename=img.filename,
            content_disposition_type="inline",
        )

    raise HTTPException(status_code=404, detail="图片文件不存在")


@router.get("/images/{image_id}/annotated")
async def get_image_annotated(
    img: Image = Depends(get_owned_image),
    db: AsyncSession = Depends(get_db),
    max_width: int = 2560,
):
    """获取带检测框标注的图片。ownership 已校验。

    T3 图片压缩：检测框始终在**原图分辨率**上绘制以保证坐标精度，绘制
    完成后再按 max_width 统一缩放。
    - `max_width=0`：标注后的全分辨率图
    - `max_width>0`（默认 2560）：标注后缩放到该宽度上限
    - `max_width<0`：拒绝（400）
    """
    import io
    from fastapi.responses import FileResponse, StreamingResponse

    from app.models import RawNestDetection
    from app.services.image_render import render_annotated_image

    if max_width < 0:
        raise HTTPException(status_code=400, detail="max_width 不能为负数")

    # 获取检测框数据
    result = await db.execute(
        select(RawNestDetection).where(RawNestDetection.image_id == str(img.id))
    )
    detections = result.scalars().all()

    cache_path = None
    if max_width > 0:
        cache_path = _annotated_cache_path(str(img.id), max_width)
        if _is_annotated_cache_fresh(cache_path, img, detections):
            return FileResponse(
                cache_path,
                filename=f"annotated_{img.filename}",
                content_disposition_type="inline",
                media_type="image/jpeg",
            )

    image_path = ObjectStorage().local_image_path(
        str(img.id), img.filename, img.storage_path
    )
    if not os.path.exists(image_path):
        raise HTTPException(status_code=404, detail="图片文件不存在")

    # 渲染逻辑统一在 image_render.render_annotated_image
    jpeg_bytes = render_annotated_image(
        image_path, detections, max_width=max_width
    )
    if cache_path is not None:
        _write_annotated_cache(cache_path, jpeg_bytes)
    return StreamingResponse(io.BytesIO(jpeg_bytes), media_type="image/jpeg")
