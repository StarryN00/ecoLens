import React from 'react';
import { Progress, Spin } from 'antd';

interface Props {
  // null 表示还没开始传，正在连接服务器
  percent: number | null;
}

const phase = (percent: number | null) => {
  if (percent === null || percent === 0) return '正在连接服务器';
  if (percent < 100) return '正在上传照片';
  return '照片已传完，正在等待服务器确认';
};

// 新建任务和追加上传共用的上传中提示
const UploadProgress: React.FC<Props> = ({ percent }) => (
  <div className="upload-progress" role="status" aria-live="polite">
    <Spin size="large" />
    <div className="upload-progress-body">
      <strong>{phase(percent)}</strong>
      <Progress percent={percent ?? 0} status="active" aria-label="上传进度" />
      <span className="muted">请不要刷新或关闭页面，否则照片可能没有传完</span>
    </div>
  </div>
);

export default UploadProgress;
