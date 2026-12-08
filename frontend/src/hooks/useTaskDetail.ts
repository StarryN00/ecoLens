import { useState, useEffect, useCallback, useRef } from 'react';
import { taskApi } from '../services/api';
import type { Task, TaskResults, Nest, TaskImage } from '../types/task';
import { fetchAll } from '../utils/fetchAll';

const POLL_INTERVAL_MS = 4000;
const ACTIVE_STATUSES = new Set(['uploading', 'processing']);

export type DetailPart = '统计' | '虫巢' | '图片';

interface UseTaskDetailResult {
  task: Task | null;
  // null 表示没有取到，不等于 0
  results: TaskResults | null;
  nests: Nest[] | null;
  images: TaskImage[] | null;
  // 读取统计时任务的状态。完成前读到的统计不能当成最终结果
  resultsStatus: string | null;
  // 最近一次没有取到的部分；以前取到过的内容会保留
  failedParts: DetailPart[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

// 换任务时由 TaskDetail 用 key 重新挂载，所以这里不用清空上一个任务的数据。
export function useTaskDetail(id: string): UseTaskDetailResult {
  const [task, setTask] = useState<Task | null>(null);
  const [results, setResults] = useState<TaskResults | null>(null);
  const [nests, setNests] = useState<Nest[] | null>(null);
  const [images, setImages] = useState<TaskImage[] | null>(null);
  const [resultsStatus, setResultsStatus] = useState<string | null>(null);
  const [failedParts, setFailedParts] = useState<DetailPart[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const taskStatus = task?.status;

  const refetch = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const [taskData, resultsData, nestsData, imagesData] = await Promise.all([
        taskApi.getTask(id),
        taskApi.getTaskResults(id).catch(() => null),
        fetchAll<Nest>((params) => taskApi.getTaskNests(id, params), 500, true).catch(() => null),
        fetchAll<TaskImage>((params) => taskApi.getTaskImages(id, params)).catch(() => null),
      ]);
      if (request !== requestRef.current) return;
      setTask(taskData);
      // 刷新失败时保留原来的内容，再由页面提示
      if (resultsData) {
        setResults(resultsData);
        setResultsStatus(taskData.status);
      }
      if (nestsData) setNests(nestsData);
      if (imagesData) setImages(imagesData);
      const failed: DetailPart[] = [];
      if (!resultsData) failed.push('统计');
      if (!nestsData) failed.push('虫巢');
      if (!imagesData) failed.push('图片');
      setFailedParts(failed);
    } catch (err: any) {
      if (request !== requestRef.current) return;
      setError(
        err?.response?.status === 404
          ? '任务不存在，或者你没有权限查看'
          : '任务加载失败，请检查网络后重试',
      );
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    refetch();
    return () => {
      requestRef.current += 1;
    };
  }, [refetch]);

  // 任务没有结束时，每 4 秒更新一次状态。手动重新加载不会停止更新。
  useEffect(() => {
    if (!taskStatus || !ACTIVE_STATUSES.has(taskStatus)) return;

    const timer = setInterval(async () => {
      const request = requestRef.current;
      try {
        const status = await taskApi.getTaskStatus(id);
        if (request !== requestRef.current) return;
        setTask((prev) => (prev ? { ...prev, ...status } : prev));
        if (!ACTIVE_STATUSES.has(status.status)) refetch();
      } catch {
        // 偶尔一次失败，等下次更新
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [id, taskStatus, refetch]);

  return { task, results, nests, images, resultsStatus, failedParts, loading, error, refetch };
}
