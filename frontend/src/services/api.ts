import axios from 'axios';

// 使用相对路径，让 nginx 代理处理 API 请求
const API_BASE_URL = import.meta.env.VITE_API_URL || '';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

type DataApi = {
  get<T = any>(url: string, config?: any): Promise<T>;
  post<T = any>(url: string, data?: any, config?: any): Promise<T>;
  put<T = any>(url: string, data?: any, config?: any): Promise<T>;
  delete<T = any>(url: string, config?: any): Promise<T>;
};

type DirectUploadTarget = {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  url: string;
};

// 请求拦截器：自动附加 Bearer token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// 响应拦截器
api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      // 避免在已经位于 /login 或 /register 时还跳一次
      const path = window.location.pathname;
      if (path !== '/login' && path !== '/register') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

const request = api as unknown as DataApi;

// 认证相关 API
export const authApi = {
  // 登录使用 application/x-www-form-urlencoded（OAuth2PasswordRequestForm 要求）
  login: (username: string, password: string) => {
    const body = new URLSearchParams();
    body.append('username', username);
    body.append('password', password);
    return request.post('/api/v1/auth/login', body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  },
  register: (data: { username: string; password: string; email?: string }) =>
    request.post('/api/v1/auth/register', data),
  getMe: () => request.get('/api/v1/auth/me'),
  changePassword: (data: { old_password: string; new_password: string }) =>
    request.post('/api/v1/auth/change-password', data),
};

// 任务相关API
export const taskApi = {
  // params 支持 { skip, limit, status, region_id } —— region_id 过滤在后端 WHERE
  getTasks: (params?: Record<string, unknown>) =>
    request.get('/api/v1/tasks', { params }),
  getTask: (id: string) => request.get(`/api/v1/tasks/${id}`),
  createTask: (data: any) => request.post('/api/v1/tasks', data),
  deleteTask: (id: string) => request.delete(`/api/v1/tasks/${id}`),
  uploadImages: (
    taskId: string,
    formData: FormData,
    onProgress?: (percent: number | null) => void,
  ) => {
    const token = localStorage.getItem('token');
    onProgress?.(null);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/api/v1/tasks/${taskId}/images`);
      xhr.timeout = 10 * 60 * 1000;
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = (event) => {
        onProgress?.(
          event.lengthComputable
            ? Math.min(100, Math.round((event.loaded / event.total) * 100))
            : null,
        );
      };
      xhr.onload = () => {
        const payload = (() => {
          try {
            return xhr.responseText ? JSON.parse(xhr.responseText) : null;
          } catch {
            return null;
          }
        })();
        if (xhr.status === 401) {
          localStorage.removeItem('token');
          window.location.href = '/login';
          reject(new Error('未授权'));
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(
            new Error(
              typeof payload?.detail === 'string'
                ? payload.detail
                : `HTTP ${xhr.status || '上传失败'}`,
            ),
          );
          return;
        }
        onProgress?.(100);
        resolve(payload);
      };
      xhr.onerror = () => reject(new Error('网络连接失败，图片尚未上传，请检查网络后重试'));
      xhr.ontimeout = () => reject(new Error('上传超过 10 分钟仍未完成，请检查网络后重试'));
      xhr.onabort = () => reject(new Error('上传已取消'));
      xhr.send(formData);
    });
  },
  uploadImagesDirectlyToCos: async (
    taskId: string,
    files: File[],
    onProgress?: (percent: number | null) => void,
  ) => {
    onProgress?.(null);
    const prepared = await request.post<{
      uploads: DirectUploadTarget[];
    }>(`/api/v1/tasks/${taskId}/images/direct-upload`, {
      images: files.map((file) => ({
        filename: file.name,
        content_type: file.type,
        size: file.size,
      })),
    });

    const uploads = prepared.uploads;
    if (uploads.length !== files.length) {
      throw new Error('服务器返回的上传地址数量异常');
    }

    const uploadedBytes = new Array(files.length).fill(0);
    const totalBytes = files.reduce((total, file) => total + file.size, 0);
    const reportProgress = () => {
      const transferred = uploadedBytes.reduce((total, size) => total + size, 0);
      onProgress?.(
        totalBytes > 0 ? Math.min(99, Math.round((transferred / totalBytes) * 100)) : 0,
      );
    };

    const uploadOne = (target: DirectUploadTarget, file: File, index: number) =>
      new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', target.url);
        xhr.setRequestHeader('Content-Type', target.content_type);
        xhr.setRequestHeader('x-cos-acl', 'private');
        xhr.timeout = 10 * 60 * 1000;
        xhr.upload.onprogress = (event) => {
          uploadedBytes[index] = event.lengthComputable ? event.loaded : 0;
          reportProgress();
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            uploadedBytes[index] = file.size;
            reportProgress();
            resolve();
          } else {
            reject(new Error(`COS 上传失败：HTTP ${xhr.status || '未知错误'}`));
          }
        };
        xhr.onerror = () => reject(new Error('COS 上传网络连接失败'));
        xhr.ontimeout = () => reject(new Error('COS 上传超过 10 分钟仍未完成'));
        xhr.send(file);
      });

    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < files.length) {
        const index = nextIndex++;
        await uploadOne(uploads[index], files[index], index);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker));

    onProgress?.(100);
    return request.post(`/api/v1/tasks/${taskId}/images/direct-upload/complete`, {
      images: uploads.map(({ id, filename, content_type, size }) => ({
        id,
        filename,
        content_type,
        size,
      })),
    });
  },
  // 新增API
  getTaskResults: (id: string) => request.get(`/api/v1/tasks/${id}/results`),
  getTaskNests: (id: string, params?: Record<string, unknown>) =>
    request.get(`/api/v1/tasks/${id}/nests`, { params }),
  getTaskImages: (id: string, params?: Record<string, unknown>) =>
    request.get(`/api/v1/tasks/${id}/images`, { params }),
  getTaskStatus: (id: string) => request.get(`/api/v1/tasks/${id}/status`),
  getTaskStatistics: (id: string) => request.get(`/api/v1/tasks/${id}/statistics`),
  getNestDetail: (id: string) => request.get(`/api/v1/nests/${id}`),
};

/**
 * 获取需要鉴权的二进制资源（图片等），返回浏览器内的 blob URL。
 *
 * 后端 /api/v1/images/* 接口在 Team A 的安全加固后强制要求 Bearer token，
 * 但浏览器原生的 <img src> 不会自动带上 Authorization 头，因此直接把
 * `/api/v1/images/{id}` 拼到 src 上会得到 401。本函数用 fetch 显式带 token
 * 取回 blob，再通过 URL.createObjectURL 把它包成一个临时 URL 给 <img> 用。
 *
 * 调用方必须负责在组件卸载/URL 更新时调用 URL.revokeObjectURL 释放内存。
 */
export async function fetchAuthedImageUrl(path: string): Promise<string> {
  return URL.createObjectURL(await fetchAuthedImageBlob(path));
}

export async function fetchAuthedImageBlob(path: string): Promise<Blob> {
  const token = localStorage.getItem('token');
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE_URL}${path}`, { headers });
  if (res.status === 401) {
    localStorage.removeItem('token');
    const p = window.location.pathname;
    if (p !== '/login' && p !== '/register') {
      window.location.href = '/login';
    }
    throw new Error('未授权');
  }
  if (!res.ok) {
    throw new Error(`Image fetch failed: ${res.status}`);
  }
  return res.blob();
}

/**
 * 下载任务的 Word 巡检报告（T5）。
 *
 * 后端 /tasks/{id}/report.docx 需要 Bearer token，浏览器原生的
 * <a download> 不会自动带 Authorization 头，所以用 fetch 显式带 token
 * 取回 .docx blob，再用一个临时 <a> 触发下载。
 */
export async function downloadTaskReportDocx(
  taskId: string,
  taskName: string,
): Promise<void> {
  const token = localStorage.getItem('token');
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(
    `${API_BASE_URL}/api/v1/tasks/${taskId}/report.docx`,
    { headers },
  );
  if (res.status === 401) {
    localStorage.removeItem('token');
    const p = window.location.pathname;
    if (p !== '/login' && p !== '/register') {
      window.location.href = '/login';
    }
    throw new Error('未授权');
  }
  if (!res.ok) {
    throw new Error(`报告导出失败: HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const date = new Date().toISOString().split('T')[0];
  link.download = `巡检报告_${sanitizeDownloadName(taskName)}_${date}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function sanitizeDownloadName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || '未命名任务';
}

// 图片相关API
export const imageApi = {
  /**
   * @deprecated 返回的是裸 URL，<img src> 不会自动带 Bearer token，会 401。
   * 请改用 `imageApi.fetchImage(id)` 拿到 blob URL 再交给 <img>。
   */
  getImage: (id: string) => api.get(`/api/v1/images/${id}`),
  /**
   * @deprecated 返回的是裸 URL，<img src> 不会自动带 Bearer token，会 401。
   * 请改用 `imageApi.fetchThumbnail(id)` 拿到 blob URL 再交给 <img>。
   */
  getThumbnail: (id: string) => `${API_BASE_URL}/api/v1/images/${id}/thumbnail`,
  /**
   * @deprecated 返回的是裸 URL，<img src> 不会自动带 Bearer token，会 401。
   * 请改用 `imageApi.fetchAnnotated(id)` 拿到 blob URL 再交给 <img>。
   */
  getAnnotated: (id: string) => `${API_BASE_URL}/api/v1/images/${id}/annotated`,

  // 推荐用法：返回 blob URL，调用方负责 URL.revokeObjectURL 清理
  fetchImage: (id: string) => fetchAuthedImageUrl(`/api/v1/images/${id}`),
  fetchThumbnail: (id: string) =>
    fetchAuthedImageUrl(`/api/v1/images/${id}/thumbnail`),
  fetchAnnotated: (id: string) =>
    fetchAuthedImageUrl(`/api/v1/images/${id}/annotated`),
};

// 管理员用户管理 API (T8)
export const adminApi = {
  listUsers: (skip = 0, limit = 50) =>
    request.get('/api/v1/admin/users', { params: { skip, limit } }),
  createUser: (data: {
    username: string;
    password: string;
    email?: string;
    is_admin?: boolean;
  }) => request.post('/api/v1/admin/users', data),
  updateUser: (
    id: string,
    data: { is_active?: boolean; is_admin?: boolean; new_password?: string },
  ) => request.put(`/api/v1/admin/users/${id}`, data),
  deleteUser: (id: string) => request.delete(`/api/v1/admin/users/${id}`),
};

// 行政区域 API (T1 多级目录架构：市/区/街镇 三级树)
export const regionApi = {
  // 完整三级树：[{...city, children:[{...district, children:[town]}]}]
  getTree: () => api.get('/api/v1/regions/tree'),
  // 分层查询
  list: (params?: { level?: string; parent_id?: string }) =>
    request.get('/api/v1/regions/', { params }),
  create: (data: { name: string; level: string; parent_id?: string }) =>
    request.post('/api/v1/regions/', data),
  update: (id: string, data: { name: string }) =>
    request.put(`/api/v1/regions/${id}`, data),
  remove: (id: string) => request.delete(`/api/v1/regions/${id}`),
};

export default api;
