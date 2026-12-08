import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Cascader, Empty, Grid, Input, Pagination, Progress, Segmented, Skeleton, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon';
import Notice from '../components/Notice';
import { getStatusTag, percentOf } from '../components/task/taskUtils';
import { formatServerTime } from '../utils/time';
import { regionApi, taskApi } from '../services/api';
import type { Task } from '../types/task';
import { fetchAll } from '../utils/fetchAll';

const PAGE_SIZE = 10;

interface RegionNode {
  id: string;
  name: string;
  children?: RegionNode[];
}

interface CascaderOption {
  value: string;
  label: string;
  children?: CascaderOption[];
}

const toCascaderOptions = (nodes: RegionNode[]): CascaderOption[] =>
  nodes.map((n) => ({
    value: n.id,
    label: n.name,
    children: n.children?.length ? toCascaderOptions(n.children) : undefined,
  }));

// 把选中的 [市, 区, 街镇] id 转成路径，例如“示例市/东湖区”
const toRegionPath = (ids: string[], options: CascaderOption[]) => {
  const names: string[] = [];
  let level: CascaderOption[] | undefined = options;
  for (const id of ids) {
    const node: CascaderOption | undefined = level?.find((item) => item.value === id);
    if (!node) return null;
    names.push(node.label);
    level = node.children;
  }
  return names.join('/');
};

const isActive = (task: Task) => task.status === 'uploading' || task.status === 'processing';

const STATUS_FILTERS = {
  all: { label: '全部', test: () => true },
  active: { label: '进行中', test: isActive },
  failed: { label: '检测失败', test: (task: Task) => task.status === 'failed' },
  completed: { label: '已完成', test: (task: Task) => task.status === 'completed' },
};
type StatusFilter = keyof typeof STATUS_FILTERS;

const TaskProgress: React.FC<{ task: Task }> = ({ task }) =>
  task.total_images > 0 ? (
    <div className="task-progress">
      <span className="num">{task.processed_images} / {task.total_images}</span>
      {task.status !== 'completed' && (
        <Progress
          percent={percentOf(task.processed_images, task.total_images)}
          showInfo={false}
          size="small"
          status={task.status === 'failed' ? 'exception' : 'normal'}
        />
      )}
    </div>
  ) : (
    <span className="muted">还没有图片</span>
  );

const TaskList: React.FC = () => {
  // null 表示还没有取到，不等于没有任务
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [regionOptions, setRegionOptions] = useState<CascaderOption[]>([]);
  const [regionFailed, setRegionFailed] = useState(false);
  const [regionLoaded, setRegionLoaded] = useState(false);
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const requestRef = useRef(0);
  const navigate = useNavigate();
  const screens = Grid.useBreakpoint();
  const wide = screens.lg !== false; // 992px 以下逐条显示
  const roomy = screens.xl !== false; // 1200px 以下把区域放到任务名称下面

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setFailed(false);
    setRegionFailed(false);
    regionApi
      .getTree()
      .then((data: any) => {
        setRegionOptions(toCascaderOptions(data?.items || []));
        setRegionLoaded(true);
      })
      .catch(() => setRegionFailed(true));
    try {
      // 统计和筛选需要完整列表；分批读取，不能只取默认的前 20 条。
      const all = await fetchAll<Task>((page) => taskApi.getTasks(page), 100);
      if (request === requestRef.current) setTasks(all);
    } catch {
      if (request === requestRef.current) setFailed(true);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  // 筛选条件放在网址里，从详情返回或刷新后还在
  const statusParam = params.get('status') as StatusFilter | null;
  const status: StatusFilter = statusParam && statusParam in STATUS_FILTERS ? statusParam : 'all';
  const keyword = params.get('q') ?? '';
  const regionParam = params.get('region') ?? '';
  const regionIds = regionParam ? regionParam.split(',') : [];
  const regionPath = regionParam ? toRegionPath(regionIds, regionOptions) : null;
  // 网址里有区域条件，但区域还没有加载出来或已经不存在：不能假装已经筛选
  const regionPending = !!regionParam && !regionPath && !regionLoaded && !regionFailed;
  const regionInvalid = !!regionParam && !regionPath && !regionPending;
  const hasFilter = status !== 'all' || !!keyword || !!regionParam;

  const setParam = (key: string, value: string) => {
    setPage(1);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };
  const clearFilters = () => {
    setPage(1);
    setParams({}, { replace: true });
  };

  const all = useMemo(() => tasks ?? [], [tasks]);
  // 先按区域和关键词筛选，再计算各状态的数量
  const scoped = useMemo(() => {
    const word = keyword.trim().toLowerCase();
    return all.filter((task) => {
      if (
        regionPath &&
        task.region_path !== regionPath &&
        !task.region_path?.startsWith(`${regionPath}/`)
      ) {
        return false;
      }
      return (
        !word ||
        [task.task_name, task.area_name, task.operator].some((text) =>
          text?.toLowerCase().includes(word),
        )
      );
    });
  }, [all, keyword, regionPath]);
  const visible = scoped.filter(STATUS_FILTERS[status].test);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / PAGE_SIZE)));

  const activeCount = all.filter(isActive).length;
  const failedCount = all.filter(STATUS_FILTERS.failed.test).length;
  const unassignedCount = all.filter((task) => !task.region_path).length;
  const totalImages = all.reduce((sum, task) => sum + (task.total_images || 0), 0);
  const processedImages = all.reduce((sum, task) => sum + (task.processed_images || 0), 0);

  // 按区汇总，需要跟进的排在前面
  const districts = useMemo(() => {
    const map = new Map<string, { name: string; tasks: number; images: number; done: number; follow: number }>();
    all.forEach((task) => {
      const parts = task.region_path?.split('/').filter(Boolean) ?? [];
      const name = parts.length ? parts.slice(0, 2).join(' / ') : '未分配区域';
      const row = map.get(name) ?? { name, tasks: 0, images: 0, done: 0, follow: 0 };
      row.tasks += 1;
      row.images += task.total_images || 0;
      row.done += task.processed_images || 0;
      if (isActive(task) || task.status === 'failed') row.follow += 1;
      map.set(name, row);
    });
    return [...map.values()].sort((a, b) => b.follow - a.follow || b.images - a.images);
  }, [all]);

  const columns: ColumnsType<Task> = [
    {
      title: '任务',
      key: 'task',
      render: (_, task) => (
        <div className="cell-main">
          <Link to={`/tasks/${task.id}`} onClick={(event) => event.stopPropagation()}>{task.task_name}</Link>
          <span>
            {[!roomy && (task.region_path?.split('/').join(' / ') || '未分配区域'), task.area_name, task.operator]
              .filter(Boolean)
              .join(' · ') || '—'}
          </span>
        </div>
      ),
    },
    ...(roomy
      ? [
          {
            title: '所属区域',
            key: 'region',
            width: 230,
            render: (_: unknown, task: Task) =>
              task.region_path?.split('/').join(' / ') || <span className="muted">未分配</span>,
          },
        ]
      : []),
    { title: '状态', key: 'status', width: 110, render: (_, task) => getStatusTag(task.status, task.total_images) },
    { title: '已处理图片', key: 'progress', width: 150, render: (_, task) => <TaskProgress task={task} /> },
    {
      title: '创建时间',
      key: 'created',
      width: 160,
      render: (_, task) => <span className="num">{formatServerTime(task.created_at)}</span>,
    },
  ];

  const pager = {
    current: currentPage,
    pageSize: PAGE_SIZE,
    total: visible.length,
    showSizeChanger: false,
    onChange: setPage,
  };

  const empty = hasFilter ? (
    <Empty image={<Icon name="audit" variant="duo" size={40} />} description="没有找到符合条件的任务">
      <Button onClick={clearFilters}>清空筛选</Button>
    </Empty>
  ) : (
    <Empty
      image={<Icon name="audit" variant="duo" size={40} />}
      description="还没有巡检任务。点右上角的“新建任务”，上传无人机照片后会自动检测"
    />
  );

  return (
    <div className="eco-page">
      <div className="eco-page-header">
        <div className="min-0">
          <h1 className="eco-page-title">巡检任务</h1>
          <div className="eco-page-desc num">
            {tasks
              ? `共 ${all.length} 个任务，${activeCount} 个进行中；已处理 ${processedImages} / ${totalImages} 张图片`
              : failed ? '任务没有加载出来' : '正在加载…'}
          </div>
        </div>
        <div className="eco-actions">
          <Button aria-label="刷新" title="刷新" icon={<Icon name="refresh" />} loading={loading && !!tasks} onClick={load} />
          <Button type="primary" icon={<Icon name="add" />} onClick={() => navigate('/tasks/create')}>
            新建任务
          </Button>
        </div>
      </div>

      {failed && (
        <Notice
          tone="error"
          title={tasks ? '刷新失败，当前显示的是之前的内容' : '任务列表加载失败'}
          action={<Button onClick={load}>重新加载</Button>}
        >
          请检查网络后重试
        </Notice>
      )}
      {failedCount > 0 && status !== 'failed' && (
        <Notice
          tone="warning"
          title={`${failedCount} 个任务检测失败`}
          action={
            <Button onClick={() => { setPage(1); setParams({ status: 'failed' }, { replace: true }); }}>
              查看失败任务
            </Button>
          }
        >
          这些任务的检测结果不完整
        </Notice>
      )}

      {regionInvalid && (
        <Notice
          tone="warning"
          title={regionFailed ? '区域没有加载出来，当前没有按区域筛选' : '选择的区域已经不存在，当前没有按区域筛选'}
          action={
            regionFailed
              ? <Button onClick={load}>重新加载</Button>
              : <Button onClick={() => setParam('region', '')}>清空区域</Button>
          }
        />
      )}

      {!tasks || regionPending ? (
        !failed && <div className="eco-panel panel-pad"><Skeleton active paragraph={{ rows: 8 }} /></div>
      ) : (
        <>
          <section className="eco-panel" aria-label="任务列表">
            <div className="eco-toolbar">
              <div className="scroll-x">
                <Segmented
                  aria-label="按状态筛选"
                  value={status}
                  onChange={(value) => setParam('status', value === 'all' ? '' : String(value))}
                  options={(Object.keys(STATUS_FILTERS) as StatusFilter[]).map((key) => ({
                    value: key,
                    label: `${STATUS_FILTERS[key].label} ${scoped.filter(STATUS_FILTERS[key].test).length}`,
                  }))}
                />
              </div>
              <div className="eco-filter">
                <Cascader
                  aria-label="按区域筛选"
                  options={regionOptions}
                  value={regionPath ? regionIds : undefined}
                  onChange={(value) => setParam('region', ((value as string[]) || []).join(','))}
                  placeholder={regionFailed ? '区域加载失败' : '全部区域'}
                  disabled={regionFailed}
                  changeOnSelect
                  allowClear
                  className="filter-region"
                />
                <Input
                  aria-label="搜索任务名称、巡检区域说明或操作员"
                  prefix={<Icon name="search" size={16} />}
                  placeholder="搜索任务、区域说明或操作员"
                  value={keyword}
                  onChange={(event) => setParam('q', event.target.value)}
                  allowClear
                  className="filter-search"
                />
                {hasFilter && <Button type="text" onClick={clearFilters}>清空</Button>}
              </div>
            </div>

            {visible.length === 0 ? <div className="panel-pad">{empty}</div> : wide ? (
              <Table
                className="task-table"
                columns={columns}
                dataSource={visible}
                rowKey="id"
                tableLayout="fixed"
                pagination={{ ...pager, showTotal: (total) => `共 ${total} 个` }}
                onRow={(task) => ({ onClick: () => navigate(`/tasks/${task.id}`) })}
              />
            ) : (
              <>
                <ul className="task-cards">
                  {visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((task) => (
                    <li key={task.id}>
                      <Link to={`/tasks/${task.id}`} className="task-card">
                        <span className="task-card-head">
                          <strong>{task.task_name}</strong>
                          {getStatusTag(task.status, task.total_images)}
                        </span>
                        <span className="muted">{task.region_path?.split('/').join(' / ') || '未分配区域'}</span>
                        <span className="task-card-foot">
                          <TaskProgress task={task} />
                          <span className="num muted">{formatServerTime(task.created_at)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Pagination {...pager} simple align="center" className="task-pager" />
              </>
            )}
          </section>

          {districts.length > 0 && (
            <section aria-labelledby="district-title">
              <div className="section-head">
                <h2 id="district-title">各区情况</h2>
                <span className="muted">
                  按全部任务统计{unassignedCount > 0 && `，${unassignedCount} 个任务还没有分配区域`}
                </span>
              </div>
              <ul className="district-grid">
                {districts.map((item) => (
                  <li key={item.name} className="district">
                    <div className="district-head">
                      <strong>{item.name}</strong>
                      {item.follow > 0 && <span className="chip chip-medium">{item.follow} 个待跟进</span>}
                    </div>
                    <span className="num muted">
                      {item.tasks} 个任务 · 已处理 {item.done} / {item.images} 张
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default TaskList;
