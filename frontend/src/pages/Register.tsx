import React, { useState } from 'react';
import { Form, Input, Button, Card, message } from 'antd';
import { useNavigate, Link } from 'react-router-dom';
import { authApi } from '../services/api';
import { errorText } from '../utils/errorText';

interface RegisterValues {
  username: string;
  password: string;
  email?: string;
}

const Register: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const onFinish = async (values: RegisterValues) => {
    setLoading(true);
    try {
      await authApi.register({
        username: values.username,
        password: values.password,
        email: values.email || undefined,
      });
    } catch (error: any) {
      message.error(errorText(error, '注册失败'));
      setLoading(false);
      return;
    }
    // 账号已经建好，自动登录失败时不能提示“注册失败”
    try {
      const loginResp = await authApi.login(values.username, values.password);
      const token = (loginResp as any)?.access_token;
      if (token) {
        localStorage.setItem('token', token);
        message.success('注册成功');
        navigate('/tasks');
      } else {
        message.info('注册成功，请登录');
        navigate('/login');
      }
    } catch {
      message.info('注册成功，但没有自动登录，请手动登录');
      navigate('/login');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-visual">
        <div className="auth-title">建立巡检协作账号</div>
        <div className="auth-copy">
          注册后可以上传巡检照片、查看检测结果。管理员权限由管理员开通。
        </div>
      </section>
      <section className="auth-form-wrap">
        <Card className="auth-card" title="注册账号">
        <Form name="register" layout="vertical" requiredMark={false} onFinish={onFinish} autoComplete="off">
          <Form.Item
            name="username"
            label="用户名"
            rules={[
              { required: true, message: '请输入用户名' },
              { min: 3, max: 64, message: '用户名需要 3-64 个字符' },
            ]}
          >
            <Input size="large" />
          </Form.Item>

          <Form.Item
            name="email"
            label="邮箱（可选）"
            rules={[{ type: 'email', message: '邮箱格式不正确' }]}
          >
            <Input size="large" />
          </Form.Item>

          <Form.Item
            name="password"
            label="密码"
            rules={[
              { required: true, message: '请输入密码' },
              { min: 6, max: 128, message: '密码需要 6-128 个字符' },
            ]}
          >
            <Input.Password size="large" />
          </Form.Item>

          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={loading}
            >
              注册
            </Button>
          </Form.Item>
          <div style={{ textAlign: 'center' }}>
            已有账号？<Link to="/login">去登录</Link>
          </div>
        </Form>
        </Card>
      </section>
    </div>
  );
};

export default Register;
