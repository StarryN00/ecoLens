import React, { useEffect, useRef, useState } from 'react';
import {
  Skeleton,
  Tree,
  Button,
  Modal,
  Input,
  message,
  Popconfirm,
  Empty,
} from 'antd';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import { regionApi } from '../../services/api';
import { errorText } from '../../utils/errorText';

interface RegionNode {
  id: string;
  name: string;
  level: string;
  full_path: string;
  children: RegionNode[];
}

const LEVEL_LABEL: Record<string, string> = {
  city: '市',
  district: '区',
  town: '街镇',
};
// 每一级的下一级（town 无下级）
const CHILD_LEVEL: Record<string, string> = {
  city: 'district',
  district: 'town',
};

interface ModalState {
  open: boolean;
  mode: 'create' | 'rename';
  level?: string;
  parentId?: string;
  targetId?: string;
  title: string;
}

const RegionAdmin: React.FC = () => {
  // null 表示还没有取到，不等于没有区域
  const [tree, setTree] = useState<RegionNode[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [modal, setModal] = useState<ModalState>({
    open: false,
    mode: 'create',
    title: '',
  });
  const [nameInput, setNameInput] = useState('');

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const data: any = await regionApi.getTree();
      setTree(data?.items || []);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = (level: string, parentId?: string) => {
    setNameInput('');
    setModal({
      open: true,
      mode: 'create',
      level,
      parentId,
      title: `新增${LEVEL_LABEL[level]}`,
    });
  };

  const openRename = (node: RegionNode) => {
    setNameInput(node.name);
    setModal({
      open: true,
      mode: 'rename',
      targetId: node.id,
      title: `重命名「${node.name}」`,
    });
  };

  const handleOk = async () => {
    const name = nameInput.trim();
    if (!name) {
      message.warning('请输入区域名称');
      return;
    }
    // 防止连点或连按回车，重复创建
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (modal.mode === 'create') {
        await regionApi.create({
          name,
          level: modal.level as string,
          parent_id: modal.parentId,
        });
        message.success('已创建');
      } else {
        await regionApi.update(modal.targetId as string, { name });
        message.success('已重命名');
      }
      setModal((m) => ({ ...m, open: false }));
      load();
    } catch (e: any) {
      message.error(errorText(e, '保存失败'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await regionApi.remove(id);
      message.success('已删除');
      load();
    } catch (e: any) {
      message.error(errorText(e, '删除失败'));
    }
  };

  // RegionNode 树 -> antd Tree DataNode，title 内联操作按钮
  const toTreeData = (nodes: RegionNode[]): any[] =>
    nodes.map((n) => {
      const childLevel = CHILD_LEVEL[n.level];
      return {
        key: n.id,
        title: (
          <div className="region-row">
            <span className="region-name">
              {n.name} <span className="muted">{LEVEL_LABEL[n.level] || '未知级别'}</span>
            </span>
            <span className="row-actions">
            {childLevel && (
              <Button
                type="text"
                aria-label={`在${n.name}下新增${LEVEL_LABEL[childLevel]}`}
                onClick={() => openCreate(childLevel, n.id)}
              >
                新增{LEVEL_LABEL[childLevel]}
              </Button>
            )}
            <Button type="text" aria-label={`重命名${n.name}`} onClick={() => openRename(n)}>
              重命名
            </Button>
            <Popconfirm
              title={`确定删除${n.name}吗？`}
              description="删除后不能恢复。区域下还有子区域或巡检任务时，不能删除。"
              overlayStyle={{ maxWidth: 320 }}
              okText="删除"
              okButtonProps={{ danger: true }}
              cancelText="取消"
              onConfirm={() => handleDelete(n.id)}
            >
              <Button type="text" className="quiet" aria-label={`删除${n.name}`}>
                删除
              </Button>
            </Popconfirm>
            </span>
          </div>
        ),
        children:
          n.children && n.children.length > 0
            ? toTreeData(n.children)
            : undefined,
      };
    });

  return (
    <div className="eco-page">
      <div className="eco-page-header">
        <div>
          <h1 className="eco-page-title">区域管理</h1>
          <div className="eco-page-desc">
            按市、区、街镇三级管理。新建任务时，必须选到街镇。
          </div>
        </div>
        <div className="eco-actions">
          <Button
            type="primary"
            icon={<Icon name="add" />}
            onClick={() => openCreate('city')}
          >
            新增市
          </Button>
        </div>
      </div>
      {failed && (
        <Notice
          tone="error"
          title={tree ? '刷新失败，当前显示的是之前的内容' : '区域加载失败'}
          action={<Button loading={loading} onClick={load}>重新加载</Button>}
        >
          请检查网络后重试
        </Notice>
      )}
      {(tree || !failed) && (
        <section className="eco-panel panel-pad region-panel" aria-label="区域列表">
          {!tree ? <Skeleton active paragraph={{ rows: 6 }} /> : tree.length === 0 ? (
            <Empty
              image={<Icon name="address" variant="duo" size={40} />}
              description="还没有区域，请先点击“新增市”"
            />
          ) : (
            <Tree treeData={toTreeData(tree)} selectable={false} blockNode />
          )}
        </section>
      )}
        <Modal
          title={modal.title}
          open={modal.open}
          onOk={handleOk}
          onCancel={() => setModal((m) => ({ ...m, open: false }))}
          confirmLoading={saving}
          destroyOnHidden
        >
          <Input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            aria-label="区域名称"
            placeholder="区域名称"
            maxLength={100}
            onPressEnter={handleOk}
          />
        </Modal>
    </div>
  );
};

export default RegionAdmin;
