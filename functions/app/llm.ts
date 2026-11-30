export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface HistoryTurn {
  role: "user" | "assistant";
  text: string;
}

export interface DashScopeConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export const DEFAULT_DASHSCOPE_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";
export const DEFAULT_DASHSCOPE_MODEL = "qwen4-max";
export const DEFAULT_VISION_MODEL = "qwen3-vl-plus";
export const DEFAULT_ASR_MODEL = "qwen3-asr-flash";

// 站点 Secret 编辑框常被整行粘贴（`DASHSCOPE_API_KEY=...`）、连同引号或 `Bearer ` 前缀；
// 这里只做边界清洗，不猜测或改写密钥本身。内部换行仍视为配置错误。
function normalizeApiKey(raw: string | undefined): string {
  let key = (raw ?? "").trim();
  key = key.replace(/^(?:export\s+)?DASHSCOPE_API_KEY\s*=\s*/, "");
  for (const wrapper of ['"', "'", "`"]) {
    if (key.length > 1 && key.startsWith(wrapper) && key.endsWith(wrapper)) {
      key = key.slice(1, -1).trim();
    }
  }
  key = key.replace(/^Bearer\s+/i, "").trim();
  return key;
}

export function dashScopeConfig(
  getEnv: (name: string) => string | undefined,
): DashScopeConfig | null {
  const apiKey = normalizeApiKey(getEnv("DASHSCOPE_API_KEY"));
  if (!apiKey || /[\r\n]/.test(apiKey)) return null;
  // 生产固定走官方公开兼容端点：站点 Secret 曾多次出现区域/工作空间不匹配，
  // 这里不再读取 DASHSCOPE_BASE_URL，避免再被错误端点带进 401。
  const baseUrl = DEFAULT_DASHSCOPE_BASE_URL;
  const modelEnv = getEnv("DASHSCOPE_MODEL")?.trim();
  const model = modelEnv?.length ? modelEnv : DEFAULT_DASHSCOPE_MODEL;
  if (!model || model.length > 100 || /[\r\n]/.test(model)) return null;
  return { apiKey, model, baseUrl };
}

function mediaConfig(
  getEnv: (name: string) => string | undefined,
  envName: string,
  fallback: string,
): DashScopeConfig | null {
  const base = dashScopeConfig(getEnv);
  if (!base) return null;
  const configured = getEnv(envName)?.trim();
  const model = configured && configured.length > 0 ? configured : fallback;
  if (!model || model.length > 100 || /[\r\n]/.test(model)) return null;
  return { ...base, model };
}

export function visionConfig(getEnv: (name: string) => string | undefined): DashScopeConfig | null {
  return mediaConfig(getEnv, "DASHSCOPE_VISION_MODEL", DEFAULT_VISION_MODEL);
}

export function asrConfig(getEnv: (name: string) => string | undefined): DashScopeConfig | null {
  return mediaConfig(getEnv, "DASHSCOPE_ASR_MODEL", DEFAULT_ASR_MODEL);
}

export function buildChatMessages(
  system: string,
  history: readonly HistoryTurn[],
  userMessage: string,
): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: "system", content: system }];
  for (const turn of history) {
    const text = turn.text.trim();
    if (text) messages.push({ role: turn.role, content: text });
  }
  messages.push({ role: "user", content: userMessage });
  return messages;
}

export type VisionContentPart =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export interface VisionMessage {
  role: "system" | "user" | "assistant";
  content: string | VisionContentPart[];
}

// 图片只跟随当前这一问；历史轮次仍有文本即可，避免重复上传大图。
export function buildVisionMessages(
  system: string,
  history: readonly HistoryTurn[],
  question: string,
  imageDataUrl: string,
): VisionMessage[] {
  const messages: VisionMessage[] = [{ role: "system", content: system }];
  for (const turn of history) {
    const text = turn.text.trim();
    if (text) messages.push({ role: turn.role, content: text });
  }
  messages.push({
    role: "user",
    content: [
      { type: "text", text: question },
      { type: "image_url", image_url: { url: imageDataUrl } },
    ],
  });
  return messages;
}

export interface DashScopeFrame {
  text?: string;
  done?: boolean;
  failed?: boolean;
  invalid?: boolean;
}

// OpenAI 兼容流：内容在 choices[0].delta.content，结束标记是 data: [DONE]。
export function parseDashScopeFrame(raw: string): DashScopeFrame {
  const data = raw.trim();
  if (!data) return {};
  if (data === "[DONE]") return { done: true };
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return { invalid: true };
  }
  if (!payload || typeof payload !== "object") return { invalid: true };
  const record = payload as Record<string, unknown>;
  if (record.error) return { failed: true };
  const choices = Array.isArray(record.choices) ? record.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const delta = first?.delta as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  const content = delta?.content ?? message?.content;
  return typeof content === "string" && content ? { text: content } : {};
}
