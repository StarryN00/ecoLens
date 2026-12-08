import React, { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Pagination, Segmented } from 'antd';
import type { TaskImage } from '../../types/task';
import { fetchAuthedImageUrl } from '../../services/api';
import AuthedImage from '../AuthedImage';
import Icon from '../Icon';
import { getSeverityTag, SEVERITY_TEXT } from './taskUtils';
import { formatCaptureTime } from '../../utils/time';
import { loadImageBlob, preloadImage } from '../../utils/imageCache';

const PAGE_SIZE = 24;
const STAGE_WIDTH = 1920;
const SEVERITY_ORDER: Record<string, number> = { severe: 0, medium: 1, light: 2 };

type Filter = 'hit' | 'severe' | 'medium' | 'light' | 'clear' | 'pending' | 'all';

const matches = (image: TaskImage, filter: Filter) => {
  const d = image.detection;
  if (filter === 'all') return true;
  if (filter === 'pending') return !d;
  if (filter === 'clear') return !!d && !d.has_nest;
  if (filter === 'hit') return !!d?.has_nest;
  return !!d?.has_nest && d.max_severity === filter;
};

// 缩略图放在按钮里，所以用普通 img，不用带预览的 AuthedImage。
const Thumb: React.FC<{ id: string }> = ({ id }) => {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url: string | undefined;
    let cancelled = false;
    setSrc(undefined);
    setFailed(false);
    fetchAuthedImageUrl(`/api/v1/images/${id}/thumbnail`)
      .then((next) => {
        if (cancelled) return URL.revokeObjectURL(next);
        url = next;
        setSrc(next);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);

  if (failed) return <span className="review-thumb-empty"><Icon name="image" /></span>;
  return src ? <img src={src} alt="" onError={() => setFailed(true)} /> : <span className="review-thumb-empty" />;
};

const ImageReview: React.FC<{ images: TaskImage[]; extra?: React.ReactNode }> = ({ images, extra }) => {
  const counts = useMemo(() => {
    const count = (filter: Filter) => images.filter((image) => matches(image, filter)).length;
    return {
      hit: count('hit'), severe: count('severe'), medium: count('medium'), light: count('light'),
      clear: count('clear'), pending: count('pending'), all: images.length,
    };
  }, [images]);

  const [filter, setFilter] = useState<Filter>(counts.hit > 0 ? 'hit' : 'all');
  const [selectedId, setSelectedId] = useState<string>();
  const [mode, setMode] = useState<'annotated' | 'plain'>('annotated');

  const list = useMemo(() => {
    const result = images.filter((image) => matches(image, filter));
    // 有疑似的图片，严重的排在前面；同级别保持原来的顺序
    return filter === 'hit'
      ? result.sort(
          (a, b) =>
            (SEVERITY_ORDER[a.detection?.max_severity ?? ''] ?? 3) -
            (SEVERITY_ORDER[b.detection?.max_severity ?? ''] ?? 3),
        )
      : result;
  }, [images, filter]);

  const index = Math.max(0, list.findIndex((image) => image.id === selectedId));
  const current = list[index];
  const page = Math.floor(index / PAGE_SIZE) + 1;
  const select = (next: number) => {
    if (list[next]) setSelectedId(list[next].id);
  };

  const options = (
    [
      ['hit', '有疑似'], ['severe', SEVERITY_TEXT.severe], ['medium', SEVERITY_TEXT.medium],
      ['light', SEVERITY_TEXT.light], ['clear', '无疑似'], ['pending', '未检测'], ['all', '全部'],
    ] as [Filter, string][]
  )
    .filter(([key]) => key === 'all' || key === filter || counts[key] > 0)
    .map(([value, label]) => ({ value, label: `${label} ${counts[value]}` }));

  const hasNest = !!current?.detection?.has_nest;
  const base = current && `/api/v1/images/${current.id}`;
  const imagePath = hasNest && mode === 'annotated' ? `${base}/annotated` : base;
  // 大图宽 1920 足够看清，比 2560 少下载约四成
  const stagePath = (image: TaskImage) =>
    `/api/v1/images/${image.id}${image.detection?.has_nest && mode === 'annotated' ? '/annotated' : ''}?max_width=${STAGE_WIDTH}`;
  const smallPath = (image: TaskImage) => `/api/v1/images/${image.id}/thumbnail`;

  // 看当前这张时，顺便把前后两张下载好，翻页时不用再等
  const prevImage = list[index - 1];
  const nextImage = list[index + 1];
  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    // 等当前这张下载完再预取，避免抢当前这张的网速
    loadImageBlob(stagePath(current))
      .then(() => {
        if (cancelled) return;
        if (nextImage) preloadImage(stagePath(nextImage));
        if (prevImage) preloadImage(stagePath(prevImage));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // stagePath 只依赖 mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, nextImage?.id, prevImage?.id, mode]);

  return (
    <div className="review">
      <div className="review-filters">
        <div className="scroll-x">
        <Segmented
          aria-label="按检测结果筛选图片"
          options={options}
          value={filter}
          onChange={(value) => {
            setFilter(value as Filter);
            setSelectedId(undefined);
          }}
        />
        </div>
        {extra}
      </div>

      {!current ? (
        <Empty image={<Icon name="image" variant="duo" size={40} />} description="没有符合条件的图片" />
      ) : (
        <div className="review-grid">
          <div className="review-list">
            <div className="review-thumbs">
              {list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((image) => (
                <button
                  key={image.id}
                  type="button"
                  className="review-thumb"
                  aria-current={image.id === current.id ? 'true' : undefined}
                  aria-label={`${image.filename}，${
                    image.detection?.has_nest
                      ? `疑似虫巢，${SEVERITY_TEXT[image.detection.max_severity ?? ''] ?? '未分级'}`
                      : image.detection ? '未发现疑似虫巢' : '未检测'
                  }`}
                  onClick={() => setSelectedId(image.id)}
                >
                  <Thumb id={image.id} />
                  {image.detection?.has_nest && (
                    <span className="review-thumb-tag">{getSeverityTag(image.detection.max_severity)}</span>
                  )}
                </button>
              ))}
            </div>
            {list.length > PAGE_SIZE && (
              <Pagination
                simple
                size="small"
                align="center"
                current={page}
                pageSize={PAGE_SIZE}
                total={list.length}
                onChange={(next) => select((next - 1) * PAGE_SIZE)}
              />
            )}
          </div>

          <section
            className="review-viewer"
            aria-label="图片检测结果"
            tabIndex={0}
            onKeyDown={(event) => {
              // 只处理查看区本身的按键，不影响里面的按钮和切换项
              if (event.target !== event.currentTarget) return;
              if (event.key === 'ArrowLeft') select(index - 1);
              else if (event.key === 'ArrowRight') select(index + 1);
              else return;
              event.preventDefault();
            }}
          >
            <div className="review-bar">
              <div className="review-name">
                <strong title={current.filename}>{current.filename}</strong>
                <span className="num" aria-live="polite">第 {index + 1} / {list.length} 张</span>
              </div>
              {hasNest && (
                <Segmented
                  size="small"
                  aria-label="图片显示方式"
                  value={mode}
                  onChange={(value) => setMode(value as 'annotated' | 'plain')}
                  options={[{ value: 'annotated', label: '显示标注' }, { value: 'plain', label: '隐藏标注' }]}
                />
              )}
              <div className="review-steps">
                <Button aria-label="上一张" title="上一张" icon={<Icon name="left" />} disabled={index === 0} onClick={() => select(index - 1)} />
                <Button aria-label="下一张" title="下一张" icon={<Icon name="right" />} disabled={index === list.length - 1} onClick={() => select(index + 1)} />
              </div>
            </div>

            <div className="review-stage">
              <AuthedImage
                key={imagePath}
                path={stagePath(current)}
                placeholderPath={smallPath(current)}
                originalPath={`${imagePath}?max_width=0`}
                alt={`${current.filename}${hasNest && mode === 'annotated' ? '，已标出疑似虫巢' : ''}`}
              />
            </div>

            <dl className="review-meta">
              <div>
                <dt>检测结果</dt>
                <dd>
                  {!current.detection ? '未检测' : hasNest ? (
                    <>{getSeverityTag(current.detection.max_severity)} {current.detection.nest_count ?? '—'} 个候选框</>
                  ) : '未发现疑似虫巢'}
                </dd>
              </div>
              <div>
                <dt>位置</dt>
                <dd className="num">
                  {current.has_gps && current.latitude != null && current.longitude != null
                    ? `${current.latitude.toFixed(6)}, ${current.longitude.toFixed(6)}`
                    : '没有 GPS'}
                </dd>
              </div>
              <div>
                <dt>高度</dt>
                <dd className="num">{current.altitude != null ? `${current.altitude.toFixed(1)} m` : '—'}</dd>
              </div>
              <div>
                <dt>拍摄时间</dt>
                <dd className="num">{formatCaptureTime(current.capture_time)}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}
    </div>
  );
};

export default ImageReview;
