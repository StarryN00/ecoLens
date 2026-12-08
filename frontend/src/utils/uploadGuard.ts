// 上传期间刷新或关闭浏览器时提醒。离开新建任务页后上传仍会继续，所以不放在页面组件里。
let active = 0;

const warn = (event: BeforeUnloadEvent) => {
  // 登录失效时 api.ts 会先清掉 token 再跳转，这时不能拦截
  if (!localStorage.getItem('token')) return;
  event.preventDefault();
  event.returnValue = '';
};

export const isUploading = () => active > 0;

export const trackUpload = async <T>(job: () => Promise<T>): Promise<T> => {
  active += 1;
  if (active === 1) window.addEventListener('beforeunload', warn);
  try {
    return await job();
  } finally {
    active -= 1;
    if (active === 0) window.removeEventListener('beforeunload', warn);
  }
};
