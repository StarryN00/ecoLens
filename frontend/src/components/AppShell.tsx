import React, { Suspense, useEffect, useState } from 'react';
import { Drawer, Dropdown, Modal, Spin, message } from 'antd';
import type { MenuProps } from 'antd';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import ChangePasswordModal from './ChangePasswordModal';
import Icon from './Icon';
import { authApi } from '../services/api';
import { isUploading } from '../utils/uploadGuard';

const doLogout = () => {
  localStorage.removeItem('token');
  // 完整刷新到 /login：清掉 React 内存里残留的 user 状态
  window.location.href = '/login';
};

// 菜单只决定显示什么，权限仍由 AdminRoute 和后端检查。
const NAV = [
  { to: '/tasks', icon: 'audit', label: '巡检任务', admin: false },
  { to: '/admin/regions', icon: 'address', label: '区域管理', admin: true },
  { to: '/admin/users', icon: 'account', label: '用户管理', admin: true },
];

const AppShell: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [me, setMe] = useState<{ username: string; is_admin: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    authApi
      .getMe()
      .then((data) => {
        if (!cancelled) setMe(data);
      })
      .catch(() => {
        // 401 由 api.ts 处理；其他错误时不显示管理菜单
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => setMenuOpen(false), [pathname]);

  const section = NAV.find((item) => pathname.startsWith(item.to));

  const items: MenuProps['items'] = [
    { key: 'password', label: '修改密码', icon: <Icon name="key" size={16} />, onClick: () => setPwdOpen(true) },
    {
      key: 'licenses',
      label: '开源许可',
      // Solar 图标要求署名，不要删除这个入口
      onClick: () => { window.open(`${import.meta.env.BASE_URL}third-party-notices.txt`, '_blank', 'noopener'); },
    },
    { type: 'divider' },
    {
      key: 'logout',
      label: '退出登录',
      danger: true,
      icon: <Icon name="logout" size={16} />,
      onClick: () => {
        const logout = () => {
          message.success('已退出登录');
          doLogout();
        };
        if (!isUploading()) return logout();
        Modal.confirm({
          title: '照片还在上传，确定退出吗？',
          content: '退出后上传会中断，需要重新选择照片。',
          okText: '退出登录',
          cancelText: '继续上传',
          onOk: logout,
        });
      },
    },
  ];

  const nav = (
    <nav className="side-nav" aria-label="主导航">
      {NAV.filter((item) => !item.admin || me?.is_admin).map((item) => (
        <NavLink key={item.to} to={item.to} className="side-link">
          <Icon name={item.icon} variant="duo" size={20} />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );

  const brand = (
    <button type="button" className="brand-mark" onClick={() => navigate('/tasks')}>
      <span className="brand-icon" aria-hidden="true">樟</span>
      <span className="brand-title">樟巢螟智能检测系统</span>
    </button>
  );

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        {brand}
        {nav}
      </aside>
      <div className="app-main">
        <header className="app-header">
          <button type="button" className="icon-button menu-button" aria-label="打开菜单" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" size={20} />
          </button>
          {section && pathname !== section.to ? (
            <Link to={section.to} className="back-link"><Icon name="left" size={16} />{section.label}</Link>
          ) : (
            <span className="app-header-title">{section?.label}</span>
          )}
          <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
            <button type="button" className="user-menu-trigger">
              <span className="user-menu-avatar" aria-hidden="true">
                {(me?.username || '用').slice(0, 1).toUpperCase()}
              </span>
              <span className="user-menu-name">{me?.username || '用户'}</span>
              <Icon name="down" size={14} />
            </button>
          </Dropdown>
        </header>
        <main className="app-content">
          <Suspense
            fallback={
              <div className="route-loading">
                <Spin size="large" />
                <span>正在加载页面</span>
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
      <Drawer
        placement="left"
        width={272}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="菜单"
        rootClassName="menu-drawer"
      >
        {nav}
      </Drawer>
      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} onSuccess={doLogout} />
    </div>
  );
};

export default AppShell;
