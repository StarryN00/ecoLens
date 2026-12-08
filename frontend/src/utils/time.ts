// 时间分两种，显示前要选对：
// - 系统记录的时间（任务创建、完成、账号创建等）：服务器按 UTC 保存，返回时不带时区，
//   直接 new Date 会被当成本地时间，显示早 8 小时。
// - 照片拍摄时间：相机记录的当地时间，原样显示。

const HAS_ZONE = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

export const parseServerTime = (value: string) => new Date(HAS_ZONE.test(value) ? value : `${value}Z`);

const DATE_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
};

const show = (date: Date, options: Intl.DateTimeFormatOptions = DATE_TIME) =>
  Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', options);

export const formatServerTime = (value?: string | null) => (value ? show(parseServerTime(value)) : '—');

export const formatServerDate = (value?: string | null) =>
  value ? show(parseServerTime(value), { year: 'numeric', month: '2-digit', day: '2-digit' }) : '—';

export const formatCaptureTime = (value?: string | null) => (value ? show(new Date(value)) : '—');
