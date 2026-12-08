import React, { useEffect, useState } from 'react';
import {
  Grid,
  Table,
  Button,
  Space,
  Modal,
  Form,
  Input,
  Switch,
  Popconfirm,
  message,
} from 'antd';
import Chip from '../../components/Chip';
import Icon from '../../components/Icon';
import { formatServerDate } from '../../utils/time';
import Notice from '../../components/Notice';
import { adminApi } from '../../services/api';
import { errorText } from '../../utils/errorText';
import { fetchAll } from '../../utils/fetchAll';

interface UserRecord {
  id: string;
  username: string;
  email: string | null;
  is_admin: boolean;
  is_active: boolean;
  created_at: string | null;
}

// 表单校验没通过时，输入框下面已经有提示，不用再弹一次
const showError = (error: any, fallback: string) => {
  if (!error?.errorFields) message.error(errorText(error, fallback));
};

const UserAdmin: React.FC = () => {
  // null 表示还没有取到，不等于没有用户
  const [users, setUsers] = useState<UserRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const wide = Grid.useBreakpoint().lg !== false; // 992px 以下只留账号和操作两列
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();

  const fetchUsers = async () => {
    setLoading(true);
    setFailed(false);
    try {
      // 接口默认只返回 50 个用户，这里取完整列表
      setUsers(
        await fetchAll<UserRecord>(
          ({ skip, limit }) => adminApi.listUsers(skip, limit),
          100,
          true,
        ),
      );
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleCreate = async () => {
    try {
      const values = await createForm.validateFields();
      setSubmitting(true);
      // 邮箱清空后是空字符串，后端会当成格式错误
      await adminApi.createUser({ ...values, email: values.email || undefined });
      message.success('用户创建成功');
      setCreateOpen(false);
      createForm.resetFields();
      fetchUsers();
    } catch (err: any) {
      showError(err, '创建用户失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = async () => {
    try {
      const values = await editForm.validateFields();
      setSubmitting(true);
      const payload: Record<string, unknown> = {};
      if (values.is_active !== undefined) payload.is_active = values.is_active;
      if (values.is_admin !== undefined) payload.is_admin = values.is_admin;
      if (values.new_password) payload.new_password = values.new_password;
      await adminApi.updateUser(editingUser!.id, payload);
      message.success('用户更新成功');
      setEditOpen(false);
      fetchUsers();
    } catch (err: any) {
      showError(err, '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (user: UserRecord) => {
    try {
      await adminApi.updateUser(user.id, { is_active: !user.is_active });
      message.success(user.is_active ? '已禁用用户' : '已启用用户');
      fetchUsers();
    } catch (err: any) {
      showError(err, '操作失败');
    }
  };

  const openEdit = (record: UserRecord) => {
    setEditingUser(record);
    editForm.setFieldsValue({
      is_active: record.is_active,
      is_admin: record.is_admin,
      new_password: '',
    });
    setEditOpen(true);
  };

  const roleChip = (r: UserRecord) => (
    <Chip tone={r.is_admin ? 'info' : 'neutral'}>{r.is_admin ? '管理员' : '普通用户'}</Chip>
  );
  const statusChip = (r: UserRecord) => (
    <Chip tone={r.is_active ? 'neutral' : 'danger'}>{r.is_active ? '正常' : '已禁用'}</Chip>
  );

  const infoColumns = [
    { title: '用户名', dataIndex: 'username', key: 'username' },
    {
      title: '邮箱',
      dataIndex: 'email',
      key: 'email',
      render: (v: string | null) => v || '—',
    },
    {
      title: '角色',
      key: 'is_admin',
      render: (_: unknown, r: UserRecord) => roleChip(r),
    },
    {
      title: '状态',
      key: 'is_active',
      render: (_: unknown, r: UserRecord) => statusChip(r),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (v: string | null) => formatServerDate(v),
    },
  ];

  const accountColumn = {
    title: '账号',
    key: 'account',
    render: (_: unknown, r: UserRecord) => (
      <div className="user-cell">
        <span>{r.username}</span>
        {r.email && <span className="muted">{r.email}</span>}
        <span className="user-cell-tags">{roleChip(r)}{statusChip(r)}</span>
      </div>
    ),
  };

  const columns = [
    ...(wide ? infoColumns : [accountColumn]),
    {
      title: '操作',
      key: 'action',
      width: 160,
      render: (_: unknown, record: UserRecord) => (
        <Space size={4} className="row-actions">
          <Button type="text" aria-label={`编辑 ${record.username}`} onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title={`确定${record.is_active ? '禁用' : '启用'} ${record.username} 吗？`}
            description={
              record.is_active
                ? '禁用后会立即失去访问权限，也不能再登录。任务和照片会保留，之后可以重新启用。'
                : '启用后可以用原来的密码登录。'
            }
            overlayStyle={{ maxWidth: 320 }}
            onConfirm={() => handleToggleActive(record)}
            okText={record.is_active ? '禁用' : '启用'}
            okButtonProps={{ danger: record.is_active }}
            cancelText="取消"
          >
            <Button
              type="text"
              className="quiet"
              aria-label={`${record.is_active ? '禁用' : '启用'} ${record.username}`}
            >
              {record.is_active ? '禁用' : '启用'}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="eco-page">
      <div className="eco-page-header">
        <div>
          <h1 className="eco-page-title">用户管理</h1>
          <div className="eco-page-desc">
            {users
              ? `共 ${users.length} 个账号，其中管理员 ${users.filter((u) => u.is_admin).length} 个，已禁用 ${users.filter((u) => !u.is_active).length} 个`
              : failed ? '账号没有加载出来' : '正在加载…'}
          </div>
        </div>
        <div className="eco-actions">
          <Button
            type="primary"
            icon={<Icon name="add" />}
            onClick={() => setCreateOpen(true)}
          >
            创建用户
          </Button>
        </div>
      </div>

      {failed && (
        <Notice
          tone="error"
          title={users ? '刷新失败，当前显示的是之前的内容' : '账号加载失败'}
          action={<Button onClick={fetchUsers}>重新加载</Button>}
        >
          请检查网络后重试
        </Notice>
      )}

      {(users || !failed) && (
        <section className="eco-panel admin-table" aria-label="账号列表">
          <Table
            dataSource={users ?? []}
            columns={columns}
            rowKey="id"
            loading={loading}
            pagination={{ pageSize: 20, showSizeChanger: false, showTotal: wide ? (total) => `共 ${total} 个` : undefined }}
            tableLayout="fixed"
          />
        </section>
      )}

      <Modal
        title="创建用户"
        open={createOpen}
        onOk={handleCreate}
        onCancel={() => {
          setCreateOpen(false);
          createForm.resetFields();
        }}
        confirmLoading={submitting}
        destroyOnHidden
      >
        <Form form={createForm} layout="vertical">
          <Form.Item
            name="username"
            label="用户名"
            rules={[
              { required: true, message: '请输入用户名' },
              { min: 3, max: 64, message: '用户名需要 3-64 个字符' },
            ]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="password"
            label="密码"
            rules={[
              { required: true, message: '请输入密码' },
              { min: 6, max: 128, message: '密码需要 6-128 个字符' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item name="email" label="邮箱（可选）" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="is_admin" label="角色" valuePropName="checked">
            <Switch checkedChildren="管理员" unCheckedChildren="普通用户" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`编辑用户：${editingUser?.username || ''}`}
        open={editOpen}
        onOk={handleEdit}
        onCancel={() => setEditOpen(false)}
        confirmLoading={submitting}
        destroyOnHidden
      >
        <Form form={editForm} layout="vertical">
          <Form.Item
            name="is_active"
            label="账号状态"
            valuePropName="checked"
            extra="禁用后会立即失去访问权限，也不能再登录。任务和照片会保留。"
          >
            <Switch checkedChildren="正常" unCheckedChildren="禁用" />
          </Form.Item>
          <Form.Item name="is_admin" label="角色" valuePropName="checked">
            <Switch checkedChildren="管理员" unCheckedChildren="普通用户" />
          </Form.Item>
          <Form.Item
            name="new_password"
            label="重置密码"
            rules={[{ min: 6, max: 128, message: '密码需要 6-128 个字符' }]}
          >
            <Input.Password autoComplete="new-password" placeholder="留空则不修改密码" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default UserAdmin;
