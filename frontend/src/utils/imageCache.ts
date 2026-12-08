import { fetchAuthedImageBlob } from '../services/api';

// 最近看过和预取的图片留在内存里，翻回去或点下一张时不用重新下载。
// 按登录令牌区分，换账号后不会拿到上一个账号的图。
const MAX_ENTRIES = 12;
const cache = new Map<string, Promise<Blob>>();

export const loadImageBlob = (path: string): Promise<Blob> => {
  const key = `${localStorage.getItem('token') ?? ''}\n${path}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const job = fetchAuthedImageBlob(path);
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  return job;
};

export const preloadImage = (path: string) => {
  loadImageBlob(path).catch(() => undefined);
};
