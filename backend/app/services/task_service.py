from typing import List, Optional
from uuid import UUID

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import InspectionTask


class TaskService:
    """任务服务"""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def create_task(
        self,
        task_name: str,
        area_name: Optional[str] = None,
        operator: Optional[str] = None,
        owner_id: Optional[str] = None,
        plot_area_mu: Optional[float] = None,
        forestry_sub_compartment: Optional[str] = None,
        region_id: Optional[str] = None,
    ) -> InspectionTask:
        """创建巡检任务。

        owner_id 由路由层从 current_user 注入；服务层不再自动 fallback —
        DB 列 NOT NULL，缺失会在 commit 时炸出 IntegrityError，比静默
        留个 NULL 主席更安全。

        region_id 由路由层校验（必须指向 town 级区域）后注入。
        """
        task = InspectionTask(
            task_name=task_name,
            area_name=area_name,
            operator=operator,
            owner_id=owner_id,
            plot_area_mu=plot_area_mu,
            forestry_sub_compartment=forestry_sub_compartment,
            region_id=region_id,
            status="uploading",
        )
        self.db.add(task)
        await self.db.commit()
        await self.db.refresh(task)
        return task

    async def get_task(self, task_id) -> Optional[InspectionTask]:
        """获取任务详情"""
        # 处理 UUID 或字符串类型的 task_id
        task_id_str = str(task_id)
        result = await self.db.execute(
            select(InspectionTask).where(InspectionTask.id == task_id_str)
        )
        return result.scalar_one_or_none()

    async def list_tasks(
        self,
        skip: int = 0,
        limit: int = 20,
        status: Optional[str] = None,
        owner_id: Optional[str] = None,
        region_id: Optional[str] = None,
    ) -> List[InspectionTask]:
        """查询任务列表。

        owner_id 非空时按 owner 过滤（普通用户只看自己的任务）；
        None 表示不过滤（admin 视图）。
        region_id 非空时按区域过滤——**在数据库层 WHERE**，不是前端拿到
        分页结果后再筛，否则会漏掉不在当前页的匹配任务。
        """
        query = select(InspectionTask).order_by(
            desc(InspectionTask.created_at), InspectionTask.id
        )

        if status:
            query = query.where(InspectionTask.status == status)
        if owner_id is not None:
            query = query.where(InspectionTask.owner_id == owner_id)
        if region_id:
            query = query.where(InspectionTask.region_id == region_id)

        query = query.offset(skip).limit(limit)
        result = await self.db.execute(query)
        return result.scalars().all()

    async def update_task_status(
        self, task_id: UUID, status: str, processed_images: Optional[int] = None
    ) -> bool:
        """更新任务状态"""
        task = await self.get_task(task_id)
        if not task:
            return False

        task.status = status
        if processed_images is not None:
            task.processed_images = processed_images

        await self.db.commit()
        return True

    async def delete_task(self, task_id: UUID) -> bool:
        """删除任务"""
        task = await self.get_task(task_id)
        if not task:
            return False

        await self.db.delete(task)
        await self.db.commit()
        return True

    async def increment_image_count(self, task_id) -> bool:
        """增加图片计数"""
        task = await self.get_task(task_id)
        if not task:
            return False

        task.total_images = task.total_images + 1
        await self.db.commit()
        return True

    async def increment_processed_images(self, task_id) -> bool:
        """增加已处理图片计数"""
        task = await self.get_task(task_id)
        if not task:
            return False

        task.processed_images = task.processed_images + 1
        await self.db.commit()
        return True
