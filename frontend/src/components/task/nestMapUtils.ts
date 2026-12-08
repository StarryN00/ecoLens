import type { Nest, TaskImage } from '../../types/task';
import { SEVERITY_TEXT } from './taskUtils';

export interface MapPoint {
  id: string;
  code: string;
  latitude: number;
  longitude: number;
  severity: string | null;
  confidence?: number;
  detectionCount?: number;
}

// 和 App.css 里的 --severe-mark、--medium-mark、--light-mark 一致
export const SEVERITY_MARK: Record<string, string> = {
  severe: '#c8372d',
  medium: '#e07a10',
  light: '#d9ae0b',
};
export const UNGRADED_MARK = '#5b665f';

export const severityText = (severity?: string | null) =>
  SEVERITY_TEXT[severity ?? ''] ?? '未分级';

// 有虫巢点时只标虫巢点；没有时，只标发现疑似虫巢的图片，不标其他照片。
export const buildPoints = (nests: Nest[], images: TaskImage[]): MapPoint[] => {
  if (nests.length > 0) {
    return nests.map((nest) => ({
      id: nest.id,
      code: nest.nest_code,
      latitude: nest.latitude,
      longitude: nest.longitude,
      severity: nest.severity,
      confidence: nest.confidence,
      detectionCount: nest.detection_count,
    }));
  }

  return images.flatMap((image) =>
    image.detection?.has_nest && image.has_gps && image.latitude != null && image.longitude != null
      ? [{
          id: image.id,
          code: image.filename,
          latitude: image.latitude,
          longitude: image.longitude,
          severity: image.detection.max_severity,
        }]
      : [],
  );
};

// 文件名可能含有 HTML，只能用 textContent 写入，不能拼成字符串。
export const buildInfoContent = (point: MapPoint): HTMLElement => {
  const root = document.createElement('div');
  root.className = 'amap-info-window';
  const add = (tag: string, text: string) => {
    const node = document.createElement(tag);
    node.textContent = text;
    root.appendChild(node);
  };
  add('strong', point.code);
  add('div', `坐标：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`);
  add('div', `严重程度：${severityText(point.severity)}`);
  if (typeof point.confidence === 'number') add('div', `置信度：${(point.confidence * 100).toFixed(1)}%`);
  if (typeof point.detectionCount === 'number') add('div', `候选支持数：${point.detectionCount}`);
  return root;
};
