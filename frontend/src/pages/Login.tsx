import React, { useState } from 'react';
import { Form, Input, Button, Card, message } from 'antd';
import { useNavigate, Link } from 'react-router-dom';
import { authApi } from '../services/api';
import { errorText } from '../utils/errorText';

const Login: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const onFinish = async (values: { username: string; password: string }) => {
    setLoading(true);
    try {
      const data = await authApi.login(values.username, values.password);
      const token = (data as any)?.access_token;
      if (!token) {
        throw new Error('登录响应缺少 access_token');
      }
      localStorage.setItem('token', token);
      message.success('登录成功');
      navigate('/tasks');
    } catch (error: any) {
      message.error(errorText(error, '登录失败'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-visual">
        <div className="auth-title">樟巢螟智能检测系统</div>
        <div className="auth-copy">
          面向林业巡检的无人机影像识别工作台，统一管理任务、区域、虫巢风险与检测报告。
        </div>
      </section>
      <section className="auth-form-wrap">
        <Card className="auth-card" title="登录工作台">
        <Form
          name="login"
          layout="vertical"
          requiredMark={false}
          onFinish={onFinish}
          autoComplete="off"
        >
          <Form.Item
            name="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
          >
            <Input
              size="large"
            />
          </Form.Item>

          <Form.Item
            name="password"
            label="密码"
            rules={[{ required: true, message: '请输入密码' }]}
          >
            <Input.Password
              size="large"
            />
          </Form.Item>

          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={loading}
            >
              登录
            </Button>
          </Form.Item>
          <div style={{ textAlign: 'center' }}>
            还没有账号？<Link to="/register">立即注册</Link>
          </div>
        </Form>
        </Card>
      </section>
    </div>
  );
};

export default Login;
