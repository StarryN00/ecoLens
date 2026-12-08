import { fetchAuthedImageBlob } from '../services/api';

// 最近看过和预取的图片留在内存里，翻回去或点下一张时不用重新下载。
// 按登录令牌区分，换账号后不会拿到上一个账号的图。
const MAX_ENTRIES = 12;
// 只为翻页提速，不长期保留，权限变了也很快失效
const MAX_AGE_MS = 5 * 60 * 1000;
const cache = new Map<string, { job: Promise<Blob>; at: number }>();

const keyOf = (path: string) => `${localStorage.getItem('token') ?? ''}\n${path}`;

export const loadImageBlob = (path: string): Promise<Blob> => {
  const key = keyOf(path);
  const hit = cache.get(key);
  cache.delete(key);
  if (hit && Date.now() - hit.at < MAX_AGE_MS) {
    cache.set(key, hit);
    return hit.job;
  }
  const job = fetchAuthedImageBlob(path);
  job.catch(() => cache.delete(key));
  cache.set(key, { job, at: Date.now() });
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  return job;
};

export const forgetImage = (path: string) => {
  cache.delete(keyOf(path));
};

export const preloadImage = (path: string) => {
  loadImageBlob(path).catch(() => undefined);
};
