import React from 'react';
import Icon from './Icon';

interface Props {
  tone: 'warning' | 'error';
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}

// 需要用户处理的异常。没有异常时不要显示。
const Notice: React.FC<Props> = ({ tone, title, children, action }) => (
  <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <span className="notice-icon">
      <Icon name={tone} variant="duo" size={20} />
    </span>
    <div className="notice-body">
      <strong>{title}</strong>
      {children && <span>{children}</span>}
    </div>
    {action}
  </div>
);

export default Notice;
