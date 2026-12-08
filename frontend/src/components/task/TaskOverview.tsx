import React from 'react';
import { Descriptions } from 'antd';
import type { Task } from '../../types/task';
import { getStatusTag } from './taskUtils';
import { formatServerTime } from '../../utils/time';

// 检测统计已经放在页面顶部，这里只放任务资料。
const TaskOverview: React.FC<{ task: Task }> = ({ task }) => (
  <Descriptions
    column={{ xs: 1, md: 2 }}
    layout="vertical"
    colon={false}
    items={[
      { key: 'region', label: '所属区域', children: task.region_path || '未分配' },
      { key: 'area', label: '巡检区域说明', children: task.area_name || '—' },
      { key: 'operator', label: '操作员', children: task.operator || '—' },
      { key: 'plot', label: '地块面积', children: task.plot_area_mu != null ? `${task.plot_area_mu} 亩` : '—' },
      { key: 'sub', label: '林业局小班号', children: task.forestry_sub_compartment || '—' },
      { key: 'status', label: '状态', children: getStatusTag(task.status, task.total_images) },
      { key: 'created', label: '创建时间', children: formatServerTime(task.created_at) },
      { key: 'done', label: '完成时间', children: formatServerTime(task.completed_at) },
      { key: 'id', label: '任务 ID', children: <span className="num wrap-any">{task.id}</span> },
    ]}
  />
);

export default TaskOverview;
