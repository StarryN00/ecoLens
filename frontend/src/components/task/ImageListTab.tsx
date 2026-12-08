import React, { useState } from 'react';
import { Button, Card, Segmented, Table, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { TaskImage, Task } from '../../types/task';
import { getSeverityTag, SEVERITY_TEXT } from './taskUtils';
import Icon from '../Icon';
import AuthedImage from '../AuthedImage';
import { taskApi } from '../../services/api';
import { fetchAll } from '../../utils/fetchAll';
import { parseServerTime, SERVER_TIME_ZONE } from '../../utils/time';

interface Props {
  images: TaskImage[];
  task: Task;
  loading: boolean;
}

const ImageListTab: React.FC<Props> = ({ images, task, loading }) => {
  const [imageFilter, setImageFilter] = useState<'all' | 'with_nest' | 'without_nest' | 'pending'>('all');
  const [exportingCsv, setExportingCsv] = useState(false);

  const exportImagesCsv = async () => {
    setExportingCsv(true);
    try {
      const allImages = await fetchAll<TaskImage>((params) => taskApi.getTaskImages(task.id, params));
      const csv = buildImagesCsv(allImages);
      const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const date = new Date().toISOString().split('T')[0];
      link.href = url;
      link.download = `任务图片数据_${sanitizeDownloadName(task.task_name)}_${date}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      message.success(`已导出 ${allImages.length} 条图片数据`);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'CSV导出失败';
      message.error(errorMessage);
    } finally {
      setExportingCsv(false);
    }
  };

  const imageColumns: ColumnsType<TaskImage> = [
    {
      title: '图片',
      key: 'thumbnail',
      width: 120,
      render: (_: any, record: TaskImage) => (
        <AuthedImage
          path={`/api/v1/images/${record.id}/thumbnail`}
          previewPath={`/api/v1/images/${record.id}?max_width=2560`}
          originalPath={`/api/v1/images/${record.id}?max_width=0`}
          alt={record.filename}
          style={{
            width: 100,
            height: 75,
            objectFit: 'cover',
            cursor: 'pointer',
          }}
        />
      ),
    },
    { title: '文件名', dataIndex: 'filename', key: 'filename', width: 200 },
    {
      title: 'GPS',
      dataIndex: 'has_gps',
      key: 'has_gps',
      width: 180,
      render: (has: boolean, record: TaskImage) =>
        has ? (
          <span style={{ fontSize: '12px' }}>
            {record.latitude?.toFixed(6)}, {record.longitude?.toFixed(6)}
          </span>
        ) : (
          <span className="muted">没有 GPS</span>
        ),
    },
    {
      title: '高度',
      dataIndex: 'altitude',
      key: 'altitude',
      width: 80,
      render: (v: number) => (v ? `${v.toFixed(1)}m` : '-'),
    },
    {
      title: '疑似虫巢',
      key: 'nest',
      width: 80,
      render: (_: any, record: TaskImage) => {
        if (!record.detection) return <span className="muted">未检测</span>;
        return record.detection.has_nest ? '有' : '无';
      },
    },
    {
      title: '候选框',
      key: 'candidate_count',
      width: 90,
      render: (_: any, record: TaskImage) => record.detection?.nest_count ?? '-',
    },
    {
      title: '严重程度',
      key: 'severity',
      width: 80,
      render: (_: any, record: TaskImage) => {
        if (!record.detection?.has_nest) return '-';
        return getSeverityTag(record.detection.max_severity);
      },
    },
    {
      title: '检测结果',
      key: 'annotated',
      width: 100,
      render: (_: any, record: TaskImage) => {
        if (!record.detection?.has_nest) return '-';
        return (
          <AuthedImage
            path={`/api/v1/images/${record.id}/annotated?max_width=320`}
            previewPath={`/api/v1/images/${record.id}/annotated?max_width=2560`}
            originalPath={`/api/v1/images/${record.id}/annotated?max_width=0`}
            alt="检测结果"
            style={{ width: 80, height: 60, objectFit: 'cover', cursor: 'pointer' }}
          />
        );
      },
    },
  ];

  const totalImages = images.length;
  const imagesWithNest = images.filter((img) => img.detection?.has_nest).length;
  // 没检测的图片不能算作“无疑似”
  const pendingImages = images.filter((img) => !img.detection).length;
  const imagesWithoutNest = totalImages - imagesWithNest - pendingImages;

  const filteredImages = images.filter((img) => {
    if (imageFilter === 'with_nest') return img.detection?.has_nest;
    if (imageFilter === 'without_nest') return !!img.detection && !img.detection.has_nest;
    if (imageFilter === 'pending') return !img.detection;
    return true;
  });

  return (
    <Card
      className="eco-panel"
      title="图片列表"
      loading={loading}
      extra={
        <Button
          icon={<Icon name="download" />}
          onClick={exportImagesCsv}
          loading={exportingCsv}
          disabled={loading || (images.length === 0 && task.total_images === 0)}
        >
          导出CSV
        </Button>
      }
    >
      <div className="review-filters">
        <div className="scroll-x">
          <Segmented
            aria-label="按检测结果筛选表格"
            value={imageFilter}
            onChange={(value) => setImageFilter(value as typeof imageFilter)}
            options={[
              { value: 'all', label: `全部 ${totalImages}` },
              { value: 'with_nest', label: `有疑似 ${imagesWithNest}` },
              { value: 'without_nest', label: `无疑似 ${imagesWithoutNest}` },
              ...(pendingImages > 0 ? [{ value: 'pending', label: `未检测 ${pendingImages}` }] : []),
            ]}
          />
        </div>
      </div>

      <Table
        columns={imageColumns}
        dataSource={filteredImages}
        rowKey="id"
        pagination={{ pageSize: 10 }}
        scroll={{ x: 820 }}
      />
    </Card>
  );
};

function buildImagesCsv(images: TaskImage[]): string {
  const rows = images.map((img, index) => [
    index + 1,
    img.filename,
    formatDate(img.capture_time),
    formatDate(img.created_at, true),
    img.has_gps ? formatNumber(img.latitude, 6) : '',
    img.has_gps ? formatNumber(img.longitude, 6) : '',
    formatNumber(img.altitude, 1),
    img.has_gps ? '是' : '否',
    img.detection ? (img.detection.has_nest ? '是' : '否') : '未检测',
    img.detection?.nest_count ?? '',
    img.detection?.has_nest ? (SEVERITY_TEXT[img.detection.max_severity ?? ''] ?? '未分级') : '',
  ]);

  return [
    ['序号', '照片名称', '拍摄日期', '入库日期', '纬度', '经度', '海拔高度(m)', '是否有GPS', '是否有疑似虫巢', '候选框数量', '最高严重程度'],
    ...rows,
  ].map((row) => row.map(formatCsvCell).join(',')).join('\n');
}

function formatCsvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

// utc=true 用于系统记录的时间，拍摄时间是相机的当地时间
function formatDate(value?: string | null, utc = false): string {
  if (!value) return '';
  const date = utc ? parseServerTime(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false, ...(utc ? { timeZone: SERVER_TIME_ZONE } : {}) });
}

function formatNumber(value?: number | null, digits = 6): string {
  return typeof value === 'number' ? value.toFixed(digits) : '';
}

function sanitizeDownloadName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || '未命名任务';
}

export default ImageListTab;
