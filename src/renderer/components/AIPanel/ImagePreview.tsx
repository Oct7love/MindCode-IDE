/**
 * 图片预览：优先用 Blob URL 显示，失效时退回 base64；加载中和失败各有占位。
 */
import React, { memo, useCallback, useEffect, useState } from "react";
import { McIcons } from "../McIcons";
import "./ImagePreview.css";

interface ImagePreviewProps {
  /** data URL（base64），作为备用 */
  src: string;
  /** Blob URL，优先使用（可能已被释放） */
  blobUrl?: string;
  alt?: string;
}

export const ImagePreview: React.FC<ImagePreviewProps> = memo(({ src, blobUrl, alt }) => {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [useFallback, setUseFallback] = useState(false);
  const imgSrc = useFallback ? src : blobUrl || src;

  const handleError = useCallback((): void => {
    if (!useFallback && blobUrl && src && src.startsWith("data:")) {
      setUseFallback(true);
      setStatus("loading");
    } else {
      setStatus("error");
    }
  }, [useFallback, blobUrl, src]);

  // 换了一张图就重新开始
  useEffect(() => {
    setStatus("loading");
    setUseFallback(false);
  }, [src, blobUrl]);

  if (!imgSrc || status === "error") {
    return (
      <div className="image-preview-wrapper error">
        <div className="image-error-placeholder">
          <McIcons.Image size={16} />
          <span className="image-error-text">{imgSrc ? "加载失败" : "无图片"}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`image-preview-wrapper ${status}`}>
      {status === "loading" && <div className="image-loading-spinner" />}
      <img
        src={imgSrc}
        alt={alt || "图片"}
        onLoad={() => setStatus("loaded")}
        onError={handleError}
        style={{ opacity: status === "loaded" ? 1 : 0 }}
      />
    </div>
  );
});

ImagePreview.displayName = "ImagePreview";
