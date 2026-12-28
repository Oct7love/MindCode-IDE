/**
 * useImageAttachments - 输入框里待发送的图片
 * 粘贴、拖入、点附件按钮三条路径都走 addFiles；模型不支持图片时三条路径给出同一句提示。
 */
import { useCallback, useRef, useState } from "react";
import { optionFor } from "../../../stores/useProviderStore";
import { modelsWith } from "@shared/models/catalog";
import type { ImageAttachment } from "../../../stores";

/** 撤销历史的最大深度，避免占用过多内存 */
const MAX_HISTORY = 10;

export interface ImageAttachments {
  images: ImageAttachment[];
  /** 当前模型是否接受图片（来自模型目录） */
  supportsVision: boolean;
  addFiles: (files: File[]) => void;
  removeImage: (id: string) => void;
  /** 撤销上一次添加 / 移除；没有可撤销的操作时返回 false */
  undo: () => boolean;
  /** 发送后清空，并释放预览用的 Blob URL */
  clear: () => void;
}

const VISION_MODELS = modelsWith("vision");

export function useImageAttachments(model: string): ImageAttachments {
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const historyRef = useRef<ImageAttachment[][]>([]);
  const imagesRef = useRef<ImageAttachment[]>(images);
  imagesRef.current = images;

  const supportsVision = optionFor(model)?.vision ?? VISION_MODELS.includes(model);

  const remember = useCallback((): void => {
    historyRef.current = [...historyRef.current.slice(-MAX_HISTORY + 1), imagesRef.current];
  }, []);

  const addFiles = useCallback(
    (files: File[]): void => {
      const imageFiles = files.filter((file) => file.type.startsWith("image/"));
      if (imageFiles.length === 0) return;

      if (!supportsVision) {
        window.mindcode?.dialog?.showMessageBox?.({
          type: "warning",
          title: "无法添加图片",
          message: "当前模型暂不支持图片输入。请换一个支持图片的模型后再添加。",
        });
        return;
      }

      for (const file of imageFiles) {
        // Blob URL 用于显示，base64 用于发给模型
        const blobUrl = URL.createObjectURL(file);
        const reader = new FileReader();
        reader.onload = (event): void => {
          const image: ImageAttachment = {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            data: event.target?.result as string,
            blobUrl,
            mimeType: file.type as ImageAttachment["mimeType"],
            name: file.name || "pasted-image",
            size: file.size,
          };
          remember();
          setImages((prev) => [...prev, image]);
        };
        reader.onerror = (): void => {
          console.error("[ImageAttachments] 读取图片失败:", file.name);
          URL.revokeObjectURL(blobUrl);
        };
        reader.readAsDataURL(file);
      }
    },
    [supportsVision, remember],
  );

  const removeImage = useCallback(
    (id: string): void => {
      remember();
      setImages((prev) => prev.filter((image) => image.id !== id));
    },
    [remember],
  );

  const undo = useCallback((): boolean => {
    const previous = historyRef.current.pop();
    if (!previous) return false;
    setImages(previous);
    return true;
  }, []);

  const clear = useCallback((): void => {
    for (const image of imagesRef.current) {
      if (image.blobUrl) URL.revokeObjectURL(image.blobUrl);
    }
    historyRef.current = [];
    setImages([]);
  }, []);

  return { images, supportsVision, addFiles, removeImage, undo, clear };
}
