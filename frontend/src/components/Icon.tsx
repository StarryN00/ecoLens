import React from 'react';

// Solar 图标（480 Design，CC BY 4.0），文件在 public/ui-icons.svg。
// 导航、提醒和空状态用 duo，按钮和说明用 line。
interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: string;
  variant?: 'line' | 'duo';
  size?: number;
}

const Icon: React.FC<IconProps> = ({ name, variant = 'line', size = 18, ...props }) => (
  <svg width={size} height={size} aria-hidden="true" focusable="false" {...props}>
    <use href={`${import.meta.env.BASE_URL}ui-icons.svg#${variant}-${name}`} />
  </svg>
);

export default Icon;
