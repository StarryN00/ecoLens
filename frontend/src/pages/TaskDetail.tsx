import React, { useState } from 'react';
import { Button, Empty, Progress, Result, Segmented, Skeleton, Tabs } from 'antd';
import { useNavigate, useParams } from 'react-router-dom';
import { useTaskDetail } from '../hooks/useTaskDetail';
import Icon from '../components/Icon';
import Notice from '../components/Notice';
import ReportGenerator from '../components/ReportGenerator';
import ImageListTab from '../components/task/ImageListTab';
import ImageReview from '../components/task/ImageReview';
import NestListTab from '../components/task/NestListTab';
import NestMap from '../components/task/NestMap';
import TaskOverview from '../components/task/TaskOverview';
import UploadMoreTab from '../components/task/UploadMoreTab';
import { getStatusTag, percentOf, SEVERITY_TEXT } from '../components/task/taskUtils';

const LoadFailed: React.FC<{ what: string }> = ({ what }) => (
  <Empty image={<Icon name="error" variant="duo" size={40} />} description={`${what}没有加载出来，请点上方的“重新加载”`} />
);

const TaskDetailContent: React.FC<{ id: string }> = ({ id }) => {
  const navigate = useNavigate();
  const { task, results, nests, images, resultsStatus, failedParts, loading, error, refetch } = useTaskDetail(id);
  const [tab, setTab] = useState<string>();
  const [imageView, setImageView] = useState<'review' | 'table'>('review');

  if (!task) {
    if (error) {
      return (
        <Result
          status="warning"
          title={error}
          extra={[
            <Button key="back" onClick={() => navigate('/tasks')}>返回任务列表</Button>,
            <Button key="retry" type="primary" onClick={refetch}>重新加载</Button>,
          ]}
        />
      );
    }
    return <div className="eco-panel panel-pad"><Skeleton active paragraph={{ rows: 8 }} /></div>;
  }

  const isActive = task.status === 'processing' || (task.status === 'uploading' && task.total_images > 0);
  const waitingUpload = task.status === 'uploading' && (task.total_images || 0) === 0;
  const progress = percentOf(task.processed_images, task.total_images);
  const missing = [!results && '统计', !nests && '虫巢', !images && '图片'].filter(Boolean).join('、');

  // 虫巢点在全部图片处理完后才汇总，所以未完成时的 0 不代表没有虫巢
  // 完成前读到的统计也一样：刷新失败时，不能把旧的 0 当成最终结果
  const notMerged =
    results?.nest_stats.total_unique === 0 &&
    (task.status !== 'completed' || resultsStatus !== 'completed');
  const keptParts = failedParts.filter(
    (part) => ({ 统计: results, 虫巢: nests, 图片: images })[part] !== null,
  );
  // 数据没有取完整，或者可能是旧数据时，不能导出
  const canExport = !!nests && !loading && !error && failedParts.length === 0;
  const currentTab = tab ?? (waitingUpload ? 'upload' : 'images');
  const hasUnlocated = (results?.location_stats.unlocated_candidates ?? 0) > 0;
  // 还没有汇总，或有候选框没能定位时，严重程度改用图片统计
  const byImage = notMerged || hasUnlocated;
  const risk = byImage ? results?.image_risk_stats : results?.nest_stats;
  const riskTotal = risk ? risk.severe + risk.medium + risk.light : 0;
  const candidates = results
    ? results.image_stats.total_candidate_detections ?? results.image_stats.total_nest_detections
    : null;

  const viewSwitch = (
    <Segmented
      className="view-switch"
      aria-label="图片视图"
      value={imageView}
      onChange={(value) => setImageView(value as 'review' | 'table')}
      options={[{ value: 'review', label: '看图' }, { value: 'table', label: '表格和导出' }]}
    />
  );

  const tabItems = [
    {
      key: 'images',
      label: `图片 ${images?.length ?? ''}`,
      children: !images ? <LoadFailed what="图片" /> : images.length === 0 ? (
        <Empty
          image={<Icon name="image" variant="duo" size={40} />}
          description="还没有图片，上传后会自动开始检测"
        />
      ) : (
        imageView === 'review' ? <ImageReview key={task.id} images={images} extra={viewSwitch} /> : (
          <>
            <div className="review-filters">{viewSwitch}</div>
            <ImageListTab images={images} task={task} loading={false} />
          </>
        )
      ),
    },
    {
      key: 'nests',
      label: notMerged ? '虫巢点' : `虫巢点 ${nests?.length ?? ''}`,
      children: nests ? <NestListTab nests={nests} loading={false} /> : <LoadFailed what="虫巢" />,
    },
    {
      key: 'map',
      label: '地图',
      children: nests && images ? <NestMap nests={nests} images={images} loading={false} /> : <LoadFailed what="地图数据" />,
    },
    { key: 'info', label: '任务资料', children: <TaskOverview task={task} /> },
    { key: 'upload', label: '追加上传', children: <UploadMoreTab task={task} onUploaded={refetch} /> },
  ];

  return (
    <div className="eco-page">
      <div className="eco-page-header">
        <div className="min-0">
          <div className="title-row">
            <h1 className="eco-page-title">{task.task_name}</h1>
            {getStatusTag(task.status, task.total_images)}
          </div>
          <div className="eco-page-desc">
            {[task.region_path || '未分配区域', task.area_name, task.operator].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="eco-actions">
          {waitingUpload ? (
            currentTab !== 'upload' && (
              <Button type="primary" icon={<Icon name="upload" />} onClick={() => setTab('upload')}>上传图片</Button>
            )
          ) : (
            <ReportGenerator
              primary={task.status === 'completed' && currentTab !== 'upload'}
              disabled={!canExport}
              data={{
                task_id: task.id,
                task_name: task.task_name,
                area_name: task.area_name,
                operator: task.operator,
                region_path: task.region_path ?? undefined,
                plot_area_mu: task.plot_area_mu,
                forestry_sub_compartment: task.forestry_sub_compartment,
                created_at: task.created_at,
                completed_at: task.completed_at ?? undefined,
                total_images: task.total_images,
                processed_images: task.processed_images,
                nests: nests ?? [],
              }}
            />
          )}
        </div>
      </div>

      {(error || failedParts.length > 0) && (
        <Notice
          tone="error"
          title={
            missing
              ? `${missing}数据没有加载出来`
              : `${error ? '' : keptParts.join('、')}刷新失败，当前显示的是之前的内容`
          }
          action={<Button loading={loading} onClick={refetch}>重新加载</Button>}
        >
          {missing && '没有取到的数字显示为“—”，不代表 0。'}
          {missing && keptParts.length > 0 && `${keptParts.join('、')}显示的是之前的内容。`}
          数据取完整之前不能导出报告。
        </Notice>
      )}
      {task.status === 'failed' && (
        <Notice tone="error" title={`检测失败，已处理 ${task.processed_images} / ${task.total_images} 张`}>
          下面只包含已经完成的结果。系统没有返回失败原因，请联系管理员检查。
        </Notice>
      )}

      <section className="summary" aria-label="检测概况">
        <div className="summary-item">
          <span className="summary-label">已处理图片</span>
          <strong className="summary-value num">{task.processed_images}<small> / {task.total_images}</small></strong>
          {isActive
            ? <Progress percent={progress} size="small" aria-label="检测进度" />
            : (
              <span className="summary-hint">
                {task.total_images === 0
                  ? '还没有图片'
                  : task.processed_images >= task.total_images
                    ? '已全部处理'
                    : `还有 ${task.total_images - task.processed_images} 张没有处理`}
              </span>
            )}
        </div>
        <div className="summary-item">
          <span className="summary-label">有疑似虫巢的图片</span>
          <strong className="summary-value num">{results?.image_stats.with_nests ?? '—'}</strong>
          <span className="summary-hint">共 {candidates ?? '—'} 个候选框</span>
        </div>
        <div className="summary-item">
          <span className="summary-label">疑似虫巢点</span>
          <strong className="summary-value num">{notMerged ? '—' : results?.nest_stats.total_unique ?? '—'}</strong>
          <span className="summary-hint">
            {notMerged
              ? task.status === 'completed' ? '汇总结果还没有取到' : '检测完成后才会汇总'
              : hasUnlocated ? '不含无法定位的候选框' : '已按位置去重'}
          </span>
        </div>
        <div className="summary-item summary-risk">
          <span className="summary-label">严重程度{results && (byImage ? '（按图片）' : '（按虫巢点）')}</span>
          {!risk ? <strong className="summary-value">—</strong> : (
            <>
              <div className="risk-values">
                {(['severe', 'medium', 'light'] as const).map((key) => (
                  <span key={key}>
                    <i className={`risk-dot risk-${key}`} />{SEVERITY_TEXT[key]} <strong className="num">{risk[key]}</strong>
                  </span>
                ))}
              </div>
              {riskTotal > 0 && (
                <div className="risk-bar" aria-hidden="true">
                  {(['severe', 'medium', 'light'] as const).map((key) =>
                    risk[key] > 0 ? <i key={key} className={`risk-${key}`} style={{ flexGrow: risk[key] }} /> : null,
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className="eco-panel panel-tabs">
        <Tabs activeKey={currentTab} onChange={setTab} items={tabItems} />
      </section>
    </div>
  );
};

// 换任务时重新挂载，避免短暂显示上一个任务的数据
const TaskDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  return <TaskDetailContent key={id} id={id!} />;
};

export default TaskDetail;
