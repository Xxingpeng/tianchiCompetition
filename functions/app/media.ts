export const DEFAULT_IMAGE_QUESTION = "请识别这张教学图里的解剖结构，并说明它们的位置关系。";

export const MAX_IMAGE_DATA_URL_CHARS = 2_800_000;
export const MAX_AUDIO_DATA_URL_CHARS = 8_000_000;

const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/aac",
]);

interface ParsedDataUrl {
  mime: string;
  payload: string;
}

// MediaRecorder 会带 `;codecs=opus` 之类的参数，DashScope 只接受基础 MIME，这里统一剥掉。
function parseDataUrl(value: unknown, maxChars: number): ParsedDataUrl | null {
  if (typeof value !== "string" || value.length > maxChars) return null;
  const match =
    /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) return null;
  const mime = match[1]?.toLowerCase();
  const payload = match[2];
  if (!mime || !payload || payload.length % 4 !== 0 || payload.length < 8) return null;
  return { mime, payload };
}

export function parseImage(value: unknown): string | null {
  const parsed = parseDataUrl(value, MAX_IMAGE_DATA_URL_CHARS);
  if (!parsed || !IMAGE_MIMES.has(parsed.mime)) return null;
  return `data:${parsed.mime};base64,${parsed.payload}`;
}

export function parseAudio(value: unknown): string | null {
  const parsed = parseDataUrl(value, MAX_AUDIO_DATA_URL_CHARS);
  if (!parsed || !AUDIO_MIMES.has(parsed.mime)) return null;
  return `data:${parsed.mime};base64,${parsed.payload}`;
}
