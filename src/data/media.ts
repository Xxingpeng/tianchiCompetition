import type { AssistantImage } from "./assistant";

export const MAX_IMAGE_FILE_BYTES = 12 * 1024 * 1024;
export const IMAGE_MAX_EDGE = 1024;
export const MAX_RECORDING_MS = 60_000;
export const MIN_RECORDING_MS = 600;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function validateImageFile(file: Pick<File, "type" | "size">): string | null {
  if (!IMAGE_TYPES.has(file.type)) return "请选择 JPG、PNG 或 WebP 图片。";
  if (file.size <= 0) return "这张图片没有内容，请换一张。";
  if (file.size > MAX_IMAGE_FILE_BYTES) return "图片太大，请换一张小于 12 MB 的图片。";
  return null;
}

export function formatRecordingTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function preferredAudioMime(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  try {
    if (typeof MediaRecorder === "undefined") return "";
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
  } catch {
    return "";
  }
}

async function decodeImage(
  file: File,
  url: string,
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  }
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("图片读取失败，请换一张。"));
    element.src = url;
  });
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    close: () => undefined,
  };
}

// 在浏览器内压到 1024px 长边，既控制请求体积，也避免把原图分辨率带出设备。
export async function prepareImage(file: File): Promise<AssistantImage> {
  const error = validateImageFile(file);
  if (error) throw new Error(error);
  const url = URL.createObjectURL(file);
  try {
    const {
      source,
      width: sourceWidth,
      height: sourceHeight,
      close,
    } = await decodeImage(file, url);
    try {
      if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error("图片读取失败，请换一张。");
      const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(sourceWidth, sourceHeight));
      const width = Math.max(1, Math.round(sourceWidth * scale));
      const height = Math.max(1, Math.round(sourceHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("浏览器不支持图片处理，请换一张图片。");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(source, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      if (!dataUrl.startsWith("data:image/jpeg;base64,") || dataUrl.length > 2_800_000)
        throw new Error("图片压缩后仍然太大，请换一张。");
      return { dataUrl, name: file.name };
    } finally {
      close();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
