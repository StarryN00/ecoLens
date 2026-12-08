import React, { useEffect } from 'react';
import { Modal } from 'antd';
import { useBlocker } from 'react-router-dom';

// 上传期间在站内点到别的页面时先确认。刷新和关闭浏览器由 utils/uploadGuard 提醒。
const UploadLeaveGuard: React.FC<{ uploading: boolean }> = ({ uploading }) => {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      uploading && currentLocation.pathname !== nextLocation.pathname,
  );
  // 提醒还开着时上传已经结束，就不用再拦了
  useEffect(() => {
    if (blocker.state === 'blocked' && !uploading) blocker.reset();
  }, [blocker, uploading]);

  return (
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
  );
};

export default UploadLeaveGuard;
