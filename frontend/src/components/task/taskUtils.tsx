import Chip, { type ChipTone } from '../Chip';

// 全站只在这里把状态转成中文，页面里不要直接显示 task.status。
export const getStatusTag = (status: string, totalImages?: number) => {
  if (status === 'uploading' && totalImages === 0) return <Chip tone="neutral">待上传</Chip>;
  const map: Record<string, { tone: ChipTone; text: string }> = {
    uploading: { tone: 'info', text: '上传中' },
    processing: { tone: 'info', text: '检测中' },
    completed: { tone: 'neutral', text: '已完成' },
    failed: { tone: 'danger', text: '检测失败' },
  };
  const { tone, text } = map[status] || { tone: 'neutral' as ChipTone, text: '未知状态' };
  return <Chip tone={tone}>{text}</Chip>;
};

export const SEVERITY_TEXT: Record<string, string> = {
  severe: '重度',
  medium: '中度',
  light: '轻度',
};

// 轻度也是疑似虫害，所以不用代表“正常”的绿色。
export const getSeverityTag = (severity?: string | null) => {
  if (!severity || !SEVERITY_TEXT[severity]) return <Chip tone="neutral">未分级</Chip>;
  return <Chip tone={severity as ChipTone}>{SEVERITY_TEXT[severity]}</Chip>;
};

export const formatDateTime = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
      });
};

export const percentOf = (done: number, total: number) =>
  total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
