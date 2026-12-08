import React, { useEffect, useRef, useState } from 'react';
import { Image as AntImage, Skeleton, Spin, type ImageProps } from 'antd';
import Icon from './Icon';
import { fetchAuthedImageUrl } from '../services/api';
import { forgetImage, loadImageBlob } from '../utils/imageCache';

/**
 * 一个会自动带 Bearer token 取图的 antd <Image> 包装。
 *
 * 后端 /api/v1/images/* 接口在安全加固后强制鉴权，浏览器原生 <img src>
 * 不会自动带 Authorization 头，因此这里用 fetch 取回 blob 再喂给 antd Image。
 *
 * 用 path（不带 host 的相对路径，例如 `/api/v1/images/abc/thumbnail`）替代 src。
 * 组件会在 path 变化或卸载时自动 revokeObjectURL，避免内存泄漏。
 *
 * 三态显示：
 *   - loading（首屏/重试中）→ 灰底 + Skeleton.Image 占位
 *   - errored                → "加载失败" 文案 + 重试按钮
 *   - success                → antd <Image>（支持点击预览）
 *
 * 之所以不把 antd 的 src=undefined 直接交给它：antd v5 在 src=undefined
 * 时会渲染默认 broken image 图标，UX 比明确的 loading 状态差很多，而且
 * 用户分不清"还没加载完"和"加载真的失败了"。
 */
interface AuthedImageProps extends Omit<ImageProps, 'src' | 'preview'> {
  path: string;
  // 单独的预览路径；不传则复用主图 path
  previewPath?: string;
  // 透传给 antd Image 的 preview 配置（src 由本组件管理，不要在外面传）
  previewExtra?: Omit<NonNullable<ImageProps['preview']>, 'src'>;
  // previewPath 在用户打开预览时才按需取回，避免列表加载时预取多张大图。
  // 传 originalPath（通常是 `...?max_width=0`）后，组件在图片右下角叠一个
  // "原图" 按钮，点击带 token 取未压缩原图并在新标签打开。
  originalPath?: string;
  // 大图下载期间先显示的小图（通常是已经加载过的缩略图）
  placeholderPath?: string;
}

const AuthedImage: React.FC<AuthedImageProps> = ({
  path,
  previewPath,
  previewExtra,
  originalPath,
  placeholderPath,
  fallback,
  style,
  ...rest
}) => {
  const [src, setSrc] = useState<string | undefined>(undefined);
  const [placeholderSrc, setPlaceholderSrc] = useState<string | undefined>(undefined);
  const [previewSrc, setPreviewSrc] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);
  // 重试触发器：递增即重跑 effect
  const [retryToken, setRetryToken] = useState(0);
  const previewUrlRef = useRef<string | null>(null);
  // "查看原图" 进行中标志，防止重复点击
  const [openingOriginal, setOpeningOriginal] = useState(false);

  const handleViewOriginal = async (e: React.MouseEvent) => {
    // 阻止冒泡，否则会同时触发 antd Image 的放大预览
    e.stopPropagation();
    if (!originalPath || openingOriginal) return;
    setOpeningOriginal(true);
    try {
      const url = await fetchAuthedImageUrl(originalPath);
      // 新标签打开原图。blob URL 不立即 revoke——新标签还在用它，
      // 交给该标签关闭时浏览器自行回收（用户手动触发，泄漏可忽略）。
      window.open(url, '_blank', 'noopener');
    } catch {
      // fetchAuthedImageUrl 内部已处理 401 跳转，这里静默
    } finally {
      setOpeningOriginal(false);
    }
  };

  const loadPreview = async () => {
    if (!previewPath || previewPath === path || previewSrc) return;
    try {
      const url = await fetchAuthedImageUrl(previewPath);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = url;
      setPreviewSrc(url);
    } catch {
      // 高清预览失败时保留缩略图预览，列表主图不受影响。
    }
  };

  useEffect(() => {
    // 每个 effect 闭包持有独立的 cancelled / mainUrl / previewUrl，
    // React 18 StrictMode dev 下双调用安全：
    //   首次 effect 的 fetch 即使在 cleanup 后才 resolve，也会因为自己的
    //   cancelled=true 走 revoke 分支，不会污染第二次 effect 的状态。
    let mainUrl: string | null = null;
    let placeholderUrl: string | null = null;
    let cancelled = false;

    setErrored(false);
    setLoading(true);
    setSrc(undefined);
    setPlaceholderSrc(undefined);
    setPreviewSrc(undefined);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    if (placeholderPath) {
      loadImageBlob(placeholderPath)
        .then((blob) => {
          if (cancelled) return;
          placeholderUrl = URL.createObjectURL(blob);
          setPlaceholderSrc(placeholderUrl);
        })
        .catch(() => undefined);
    }

    (async () => {
      try {
        const blob = await loadImageBlob(path);
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        mainUrl = url;
        setSrc(url);
        setLoading(false);

      } catch {
        if (!cancelled) {
          setErrored(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (mainUrl) URL.revokeObjectURL(mainUrl);
      if (placeholderUrl) URL.revokeObjectURL(placeholderUrl);
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, [path, previewPath, placeholderPath, retryToken]);

  // 容器宽高继承自外部 style，给 loading / error 占位时能保持表格行高稳定
  const containerStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#fafafa',
    border: '1px solid #f0f0f0',
    borderRadius: 4,
    color: 'var(--muted)',
    fontSize: 12,
    overflow: 'hidden',
    ...(style || {}),
  };

  if (loading && placeholderSrc) {
    return (
      <div className="image-placeholder" style={style} aria-label="加载中">
        <img src={placeholderSrc} alt="" />
        <span className="image-placeholder-tag"><Spin size="small" /> 正在加载高清图</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div style={containerStyle} aria-label="加载中">
        <Skeleton.Image
          active
          style={{ width: '100%', height: '100%', minWidth: 40, minHeight: 30 }}
        />
      </div>
    );
  }

  if (errored) {
    // 用户给了字符串 fallback：仍走 antd Image 渲染该 URL
    if (typeof fallback === 'string') {
      return <AntImage src={fallback as string} preview={false} style={style} {...rest} />;
    }
    return (
      <button
        type="button"
        style={{ ...containerStyle, fontFamily: 'inherit', cursor: 'pointer', flexDirection: 'column' }}
        title="点击重试"
        onClick={(e) => {
          e.stopPropagation();
          setRetryToken((t) => t + 1);
        }}
      >
        <Icon name="image" size={16} />
        <span style={{ marginTop: 2 }}>
          加载失败，点击重试
        </span>
      </button>
    );
  }

  // 正常态：src 一定有值
  const previewConfig = src
    ? {
        ...(previewExtra || {}),
        src: previewSrc || src,
        onVisibleChange: (visible: boolean, prevVisible: boolean) => {
          const onVisibleChange = (previewExtra as any)?.onVisibleChange as
            | ((nextVisible: boolean, previousVisible: boolean) => void)
            | undefined;
          onVisibleChange?.(visible, prevVisible);
          if (visible) void loadPreview();
        },
      }
    : false;

  const image = (
    <AntImage
      src={src}
      preview={previewConfig}
      style={style}
      {...rest}
      // 放在 rest 之后强制覆盖：罕见情况下 blob URL 拿到了但浏览器渲染
      // 失败（损坏的 JPEG 等），走我们自己的 errored 分支显示重试 UI
      onError={() => {
        // 下载到的数据打不开，重试时要重新下载
        forgetImage(path);
        setErrored(true);
      }}
    />
  );

  // 没有 originalPath：直接返回图片，行为与改造前一致
  if (!originalPath) {
    return image;
  }

  // 有 originalPath：包一层 relative 容器，右下角叠 "原图" 按钮
  return (
    <span style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
      {image}
      <button
        type="button"
        onClick={handleViewOriginal}
        disabled={openingOriginal}
        title="在新标签查看未压缩原图"
        className="image-original"
        style={{
          position: 'absolute',
          right: 2,
          bottom: 2,
          padding: '1px 6px',
          fontSize: 11,
          lineHeight: '16px',
          color: '#fff',
          background: 'rgba(0,0,0,0.55)',
          border: 'none',
          borderRadius: 3,
          cursor: openingOriginal ? 'wait' : 'pointer',
        }}
      >
                {openingOriginal ? '打开中' : '原图'}
      </button>
    </span>
  );
};

export default AuthedImage;
