// 把接口错误转成能看懂的中文。后端的 detail 是中文时直接使用。
export const errorText = (error: any, fallback: string): string => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  // 字段校验失败时，后端返回的是英文数组
  if (error?.response?.status === 422) return '填写的内容不符合要求，请检查后重试';
  if (error?.response) return `${fallback}，请稍后重试`;
  if (error?.isAxiosError) return '网络连接失败或等待超时，请检查网络后重试';
  return (error instanceof Error && error.message) || fallback;
};
