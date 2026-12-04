import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  createBrowserRouter, createRoutesFromElements, isRouteErrorResponse,
  Navigate, Route, RouterProvider, useRouteError,
} from 'react-router-dom';
import { Button, ConfigProvider, Result, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import AppShell from './components/AppShell';
import Login from './pages/Login';
import { authApi } from './services/api';
import { theme } from './theme';
import './App.css';

const Register = lazy(() => import('./pages/Register'));
const TaskList = lazy(() => import('./pages/TaskList'));
const TaskCreate = lazy(() => import('./pages/TaskCreate'));
const TaskDetail = lazy(() => import('./pages/TaskDetail'));
const UserAdmin = lazy(() => import('./pages/admin/UserAdmin'));
const RegionAdmin = lazy(() => import('./pages/admin/RegionAdmin'));

// 路由守卫
const PrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = localStorage.getItem('token');
  return token ? <>{children}</> : <Navigate to="/login" />;
};

// 管理员路由守卫：在 PrivateRoute 基础上加 is_admin 检查
const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = localStorage.getItem('token');
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    if (!token) {
      setIsAdmin(false);
      return;
    }
    authApi
      .getMe()
      .then((data: any) => setIsAdmin(data?.is_admin === true))
      .catch(() => setIsAdmin(false));
  }, [token]);

  if (!token) return <Navigate to="/login" replace />;
  if (isAdmin === null) {
    return (
      <div className="route-loading">
        <Spin size="large" />
        <span>正在验证管理员权限</span>
      </div>
    );
  }
  if (!isAdmin) return <Navigate to="/tasks" replace />;
  return <>{children}</>;
};

// 数据路由默认的错误页是英文，这里换成中文
const RouteError: React.FC = () => {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <Result
      status="warning"
      title={notFound ? '页面不存在' : '页面没有加载出来'}
      extra={[
        <Button key="back" href="/tasks">返回任务列表</Button>,
        !notFound && (
          <Button key="retry" type="primary" onClick={() => window.location.reload()}>重新加载</Button>
        ),
      ]}
    />
  );
};

// 用数据路由，上传时才能拦住站内跳转和浏览器后退（useBlocker）
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route errorElement={<RouteError />}>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      {/* 外框只加载一次，切换页面时不会重新读取用户信息 */}
      <Route element={<PrivateRoute><AppShell /></PrivateRoute>}>
        <Route path="/tasks" element={<TaskList />} />
        <Route path="/tasks/create" element={<TaskCreate />} />
        <Route path="/tasks/:id" element={<TaskDetail />} />
        <Route path="/admin/users" element={<AdminRoute><UserAdmin /></AdminRoute>} />
        <Route path="/admin/regions" element={<AdminRoute><RegionAdmin /></AdminRoute>} />
      </Route>
      <Route path="/" element={<Navigate to="/tasks" />} />
    </Route>,
  ),
);

function App() {
  return (
    <ConfigProvider locale={zhCN} theme={theme}>
      <Suspense
        fallback={
          <div className="route-loading">
            <Spin size="large" />
            <span>正在加载页面</span>
          </div>
        }
      >
        <RouterProvider router={router} />
      </Suspense>
    </ConfigProvider>
  );
}

export default App;
