/** 统一的 WebGL 可用性探测：探测完立即主动释放上下文，避免在热更新或反复弹窗中耗尽浏览器 WebGL 槽位。 */
export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
