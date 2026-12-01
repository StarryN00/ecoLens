import React, { useEffect, useRef, useState } from 'react';
import {
  Form,
  Input,
  InputNumber,
  Button,
  Cascader,
  Modal,
  Popconfirm,
  Upload,
  Result,
  Steps,
  Progress,
} from 'antd';
import { useBlocker, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import Notice from '../components/Notice';
import { regionApi, taskApi } from '../services/api';
import { errorText } from '../utils/errorText';
import { trackUpload } from '../utils/uploadGuard';

// 和后端 upload_service.py 的限制一致。超过时后端会整批拒绝，所以先在页面上说明。
const MAX_FILES = 200;
const MAX_FILE_MB = 30;
const MAX_BATCH_GB = 2;

const checkFiles = (files: any[]) => {
  if (files.length > MAX_FILES) return `每次最多上传 ${MAX_FILES} 张，现在选了 ${files.length} 张`;
  const large = files.filter((file) => file.size > MAX_FILE_MB * 1024 ** 2);
  if (large.length > 0) return `${large.length} 张照片超过 ${MAX_FILE_MB}MB，例如 ${large[0].name}`;
  const total = files.reduce((sum, file) => sum + (file.size || 0), 0);
  return total > MAX_BATCH_GB * 1024 ** 3 ? `照片总大小超过 ${MAX_BATCH_GB}GB` : null;
};

// 照片传完后还要请求后端入库。这一步没有收到明确答复时，照片可能已经入库，不能直接重传。
const isUnsure = (error: any) =>
  !!error?.isAxiosError &&
  String(error.config?.url).endsWith('/direct-upload/complete') &&
  (!error.response || error.response.status >= 500 || error.response.status === 409);

interface UploadError {
  text: string;
  unsure: boolean;
  // 已经查过一次，还是没有查到入库的照片
  checked?: boolean;
}

interface RegionNode {
  id: string;
  name: string;
  level: string;
  children?: RegionNode[];
}

interface CascaderOption {
  value: string;
  label: string;
  children?: CascaderOption[];
}

// 区域树 -> antd Cascader options。town 级无 children => 成为可选叶子。
const toCascaderOptions = (nodes: RegionNode[]): CascaderOption[] =>
  nodes.map((n) => ({
    value: n.id,
    label: n.name,
    children:
      n.children && n.children.length > 0
        ? toCascaderOptions(n.children)
        : undefined,
  }));

const TaskCreate: React.FC = () => {
  const [form] = Form.useForm();
  const [currentStep, setCurrentStep] = useState(0);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [fileList, setFileList] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(0);
  const [regionOptions, setRegionOptions] = useState<CascaderOption[]>([]);
  const [regionLoaded, setRegionLoaded] = useState(false);
  const [regionFailed, setRegionFailed] = useState(false);
  const [regionRetry, setRegionRetry] = useState(0);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<{ title: string; text: string } | null>(null);
  const [uploadError, setUploadError] = useState<UploadError | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const creatingRef = useRef(false);
  const uploadingRef = useRef(false);
  const attemptRef = useRef(0);
  const navigate = useNavigate();

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      uploading && currentLocation.pathname !== nextLocation.pathname,
  );
  // 提醒还开着时上传已经结束，就不用再拦了
  useEffect(() => {
    if (blocker.state === 'blocked' && !uploading) blocker.reset();
  }, [blocker, uploading]);

  useEffect(() => {
    let cancelled = false;
    setRegionFailed(false);
    regionApi
      .getTree()
      .then((data: any) => {
        if (!cancelled) {
          setRegionOptions(toCascaderOptions(data?.items || []));
          setRegionLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setRegionFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [regionRetry]);

  const handleCreateTask = async (values: any) => {
    // 防止连点两次，创建出两个任务
    if (creatingRef.current || taskId) return;
    creatingRef.current = true;
    setCreating(true);
    setCreateError(null);
    try {
      const { region_cascade, ...rest } = values;
      // Cascader value 是 [cityId, districtId, townId]，取最后一级 town id
      const region_id =
        Array.isArray(region_cascade) && region_cascade.length > 0
          ? region_cascade[region_cascade.length - 1]
          : undefined;
      const result = await taskApi.createTask({ ...rest, region_id });
      setTaskId(result.id);
      setCurrentStep(1);
    } catch (error: any) {
      setCreateError(
        error?.response && error.response.status < 500
          ? { title: '任务没有创建成功', text: errorText(error, '创建任务失败') }
          : {
              title: '不确定任务是否创建成功',
              text: '没有收到服务器的确认。请先到任务列表查看，没有找到再重试，以免重复创建。',
            },
      );
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const finish = (count: number) => {
    setSavedCount(count);
    setUploadError(null);
    setCurrentStep(2);
  };

  // 任务是新建的，有照片就说明之前的上传已经入库。查不到结果时返回 null，不等于 0。
  const countSaved = async (id: string): Promise<number | null> => {
    try {
      return (await taskApi.getTask(id)).total_images || 0;
    } catch {
      return null;
    }
  };

  // 重试时一直使用同一个任务，不会重新创建
  const handleUpload = async (force = false) => {
    if (!taskId || fileList.length === 0 || uploadingRef.current) return;
    uploadingRef.current = true;
    const attempt = ++attemptRef.current;
    const previous = uploadError;
    setUploading(true);
    setUploadProgress(null);
    try {
      if (previous) {
        const saved = await countSaved(taskId);
        if (saved) return finish(saved);
        if (saved === null) {
          setUploadError({
            ...previous,
            text: '暂时查不到上一次的上传结果。为了避免照片重复，这次没有重新上传，请检查网络后再试。',
          });
          return;
        }
        if (previous.unsure && !force) {
          setUploadError({
            text: '还没有查到照片，服务器可能仍在确认。建议过一会儿再检查。',
            unsure: true,
            checked: true,
          });
          return;
        }
      }
      setUploadError(null);
      const files = fileList.map((file) => file.originFileObj || file) as File[];
      const result: any = await trackUpload(() =>
        taskApi.uploadImagesDirectlyToCos(taskId, files, (percent) => {
          // 上一次失败后，其他照片可能还在传，不能影响这次的进度
          if (attempt === attemptRef.current) setUploadProgress(percent);
        }),
      );
      finish(result?.uploaded ?? files.length);
    } catch (error: any) {
      attemptRef.current += 1;
      const unsure = isUnsure(error);
      const saved = unsure ? await countSaved(taskId) : 0;
      if (saved) return finish(saved);
      setUploadError({
        text: unsure
          ? '照片已经传完，但没有收到服务器的确认，可能已经保存成功。请先检查上传结果，不要重复上传。'
          : errorText(error, '上传失败'),
        unsure,
      });
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  const fileProblem = checkFiles(fileList);
  // 不确定是否已经入库时，不能改照片，否则新选的照片可能会被漏掉
  const filesLocked = uploading || !!uploadError?.unsure;

  const uploadProps = {
    onRemove: (file: any) => {
      setFileList((prev) => prev.filter((item) => item.uid !== file.uid));
    },
    beforeUpload: (file: any) => {
      setFileList((prev) => [...prev, file]);
      return false;
    },
    fileList,
    multiple: true,
    accept: '.jpg,.jpeg,.png',
    disabled: filesLocked,
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <Form form={form} layout="vertical" onFinish={handleCreateTask}>
            {createError && (
              <div className="form-notice"><Notice tone="error" title={createError.title}>{createError.text}</Notice></div>
            )}
            <Form.Item
              label="任务名称"
              name="task_name"
              rules={[{ required: true, message: '请输入任务名称' }]}
            >
              <Input placeholder="例如: XX公园巡检" />
            </Form.Item>

            {regionFailed && (
              <div className="form-notice">
                <Notice
                  tone="error"
                  title="区域没有加载出来"
                  action={<Button onClick={() => setRegionRetry((n) => n + 1)}>重新加载</Button>}
                >
                  已填写的内容会保留
                </Notice>
              </div>
            )}
            {!regionFailed && regionLoaded && regionOptions.length === 0 && (
              <div className="form-notice">
                <Notice tone="warning" title="还没有可选的区域">
                  请管理员先在“区域管理”里添加市、区和街镇
                </Notice>
              </div>
            )}

            <Form.Item
              label="所属区域（市 / 区 / 街镇）"
              name="region_cascade"
              required
              rules={[
                {
                  validator: (_: any, value: any) =>
                    Array.isArray(value) && value.length === 3
                      ? Promise.resolve()
                      : Promise.reject(new Error('请依次选择市、区和街镇')),
                },
              ]}
            >
              <Cascader
                options={regionOptions}
                placeholder="依次选择 市 → 区 → 街镇"
                expandTrigger="hover"
              />
            </Form.Item>

            <Form.Item label="巡检区域说明" name="area_name">
              <Input placeholder="例如: 人民公园（可选，自由描述）" />
            </Form.Item>

            <Form.Item label="操作员" name="operator">
              <Input placeholder="操作员姓名" />
            </Form.Item>

            <Form.Item label="地块面积" name="plot_area_mu">
              <InputNumber
                min={0}
                precision={2}
                addonAfter="亩"
                placeholder="可选"
                style={{ width: '100%' }}
              />
            </Form.Item>

            <Form.Item label="林业局小班号" name="forestry_sub_compartment">
              <Input placeholder="例如: A-12-3（可选）" />
            </Form.Item>

            <Form.Item>
              <Button type="primary" htmlType="submit" loading={creating}>
                下一步
              </Button>
            </Form.Item>
          </Form>
        );

      case 1:
        return (
          <div className="upload-step">
            {uploadError && (
              <Notice tone={uploadError.unsure ? 'warning' : 'error'} title={uploadError.unsure ? '不确定是否上传成功' : '上传没有完成'}>
                {uploadError.text}
                {!uploadError.unsure && '。任务和已选的照片都还在，可以直接重试。'}
              </Notice>
            )}
            {fileProblem && <Notice tone="warning" title={fileProblem}>请移除部分照片后再上传</Notice>}

            <div className="upload-files">
              <Upload.Dragger {...uploadProps}>
                <Icon name="upload" size={28} />
                <div className="upload-title">把照片拖到这里，或点击选择</div>
                <div className="muted">
                  支持 JPG、PNG，每次最多 {MAX_FILES} 张，每张不超过 {MAX_FILE_MB}MB，总共不超过 {MAX_BATCH_GB}GB
                </div>
              </Upload.Dragger>
            </div>

            {uploading && (
              <div aria-live="polite">
                <Progress percent={uploadProgress ?? 0} status="active" aria-label="上传进度" />
                <span className="muted">
                  {uploadProgress === null || uploadProgress === 0
                    ? '正在连接服务器，请不要刷新或关闭页面'
                    : uploadProgress < 100
                      ? '正在上传，请不要刷新或关闭页面'
                      : '照片已传完，正在等待服务器确认，请不要刷新或关闭页面'}
                </span>
              </div>
            )}

            <div className="upload-actions">
              <Button
                type="primary"
                onClick={() => handleUpload()}
                loading={uploading}
                disabled={fileList.length === 0 || !!fileProblem}
              >
                {uploading
                  ? '正在处理'
                  : uploadError?.unsure
                    ? '检查上传结果'
                    : `${uploadError ? '重新上传' : '开始上传'} ${fileList.length} 张照片`}
              </Button>
              {uploadError?.checked && !uploading && (
                <Popconfirm
                  title="确定重新上传吗？"
                  description="如果上一次的照片稍后才保存成功，任务里可能会出现重复照片。"
                  okText="重新上传"
                  cancelText="先不上传"
                  onConfirm={() => { void handleUpload(true); }}
                >
                  <Button>仍要重新上传</Button>
                </Popconfirm>
              )}
            </div>
          </div>
        );

      case 2:
        return (
          <Result
            status="success"
            title="照片已上传"
            subTitle={`已保存 ${savedCount} 张照片，系统会自动开始检测`}
            extra={[
              <Button key="view" type="primary" onClick={() => navigate(`/tasks/${taskId}`)}>查看任务</Button>,
              <Button key="list" onClick={() => navigate('/tasks')}>返回列表</Button>,
            ]}
          />
        );

      default:
        return null;
    }
  };

  return (
    <div className="eco-page">
      <div className="eco-page-header">
        <div>
          <h1 className="eco-page-title">新建巡检任务</h1>
          <div className="eco-page-desc">
            填写任务信息并上传无人机照片，上传后会自动开始检测。
          </div>
        </div>
      </div>
      <section className="eco-panel panel-pad">
        <div className="form-narrow">
          <Steps
            className="create-steps"
            size="small"
            responsive={false}
            current={currentStep}
            items={[{ title: '基本信息' }, { title: '上传照片' }, { title: '完成' }]}
          />
          {renderStepContent()}
        </div>
      </section>
      <Modal
        title="照片还在上传，确定离开吗？"
        open={blocker.state === 'blocked'}
        okText="离开"
        cancelText="留在这里"
        onOk={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      >
        离开后，上传会在后台继续，但看不到进度；如果失败，需要在任务里重新选择照片。刷新或关闭浏览器会中断上传。
      </Modal>
    </div>
  );
};

export default TaskCreate;
