export const MAX_BODY_BYTES = 12 * 1024;
// 图片按约 1024px JPEG 压缩后 Base64 通常不足 500 KB；留 3 MB 给网关与边界情况。
export const MAX_CHAT_BODY_BYTES = 3 * 1024 * 1024;
// 录音上限 60 秒、32 kbps Opus 约 240 KB；8 MB 足以覆盖不同浏览器的编码差异。
export const MAX_AUDIO_BODY_BYTES = 8 * 1024 * 1024;

export type BodyReadResult =
  { ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" };

export async function readRequestBody(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<BodyReadResult> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, reason: "too_large" };
  }
  if (!request.body) return { ok: true, text: "" };

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, text };
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, reason: "unreadable" };
  } finally {
    reader.releaseLock();
  }
}

export function requestClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const last = forwarded?.at(-1)?.trim();
  return last ? last.slice(0, 128) : "unknown";
}
