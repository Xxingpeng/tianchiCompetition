import * as THREE from "three";
import type { Vec3 } from "./heartScene";

/**
 * 为无 UV 的解剖 GLB 几何体补充无接缝的连续斜向平面 UV，
 * 供程序化螺旋心肌纤维凹凸贴图（bumpMap）采样使用。
 */
export function ensureProceduralUVs(geometry: THREE.BufferGeometry): void {
  if (geometry.getAttribute("uv")) return;
  const position = geometry.getAttribute("position");
  if (!position || position.count === 0) return;

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;

  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.y, size.z, 1e-4);

  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 1) {
    const dx = (position.getX(i) - center.x) / span;
    const dy = (position.getY(i) - center.y) / span;
    const dz = (position.getZ(i) - box.min.z) / span;
    uvs[i * 2] = dx * 0.85 + dy * 0.52 + 0.5;
    uvs[i * 2 + 1] = dz + dy * 0.28;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

/**
 * 零外部贴图体积的程序化螺旋心肌纤维微凹凸贴图（128×128 无缝平铺），
 * 打散生硬塑料反光，呈现心外膜下斜行肌束的细腻湿润质感。
 */
export function makeMyocardiumBumpTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(size, size);
    const data = image.data;
    const twoPi = Math.PI * 2;
    for (let y = 0; y < size; y += 1) {
      const ny = y / size;
      for (let x = 0; x < size; x += 1) {
        const nx = x / size;
        // 两层周期整数倍的斜向正弦叠加，保证 0..1 边界完全无缝衔接。
        const primary = Math.sin(twoPi * (3 * nx + 2 * ny));
        const fine = Math.sin(twoPi * (9 * nx + 6 * ny + 0.08 * primary));
        const cross = Math.cos(twoPi * (2 * nx - 3 * ny));
        const v = Math.round(128 + 46 * primary + 24 * fine + 12 * cross);
        const clamped = Math.max(0, Math.min(255, v));
        const idx = (y * size + x) * 4;
        data[idx] = clamped;
        data[idx + 1] = clamped;
        data[idx + 2] = clamped;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4.5, 4.5);
  return texture;
}

/**
 * 基于 BP3D 左心房壁与肺动脉干的真实世界毫米包围盒，构建光滑无台阶的左心耳雕塑网格：
 * 位于左心房前外侧上方，向前内侧轻柔弯曲包绕肺动脉干根部，前缘带轻微耳叶起伏。
 */
export function createSmoothAuricleGeometry(
  laBounds: [Vec3, Vec3],
  paBounds: [Vec3, Vec3],
): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 40, 28);
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;

  const anchorX = laBounds[1][0] - 14.5;
  const anchorY = paBounds[0][1] + 31.0;
  const anchorZ = laBounds[1][2] - 17.5;

  const rx = 13.0;
  const ry = 17.5;
  const rz = 11.2;

  for (let i = 0; i < pos.count; i += 1) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    // 向前（-y）逐渐收窄并向内下方弯曲，模拟真实耳状盲端形态与前缘分叶感。
    const forward = Math.max(0, -uy);
    const taper = 1 - 0.34 * forward * forward;
    const scallop = 1 + 0.06 * Math.sin(uy * 8.0) * forward;

    const x = anchorX + ux * rx * taper * scallop - 5.2 * forward * forward;
    const y = anchorY + uy * ry;
    const z = anchorZ + uz * rz * taper - 2.6 * forward;

    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  ensureProceduralUVs(geometry);
  return geometry;
}

/**
 * 将带有世界毫米大偏移（如 BP3D 的 z ≈ 1229 mm）的解剖组件通过内层 pivot 永久归零到局部原点，
 * 再由外层 root 统一缩放到直径 2 个世界单位。
 * 这样心跳缩放与绕 Z 轴转向始终以心脏真实质心 (0, 0, 0) 为支点，不会发生位移飞出视锥或偏心甩动。
 */
export function normalizeHeartRig(root: THREE.Group, pivot: THREE.Group): number {
  pivot.position.set(0, 0, 0);
  root.position.set(0, 0, 0);
  root.scale.setScalar(1);
  root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(pivot);
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const rawSize = Math.max(rawBox.getSize(new THREE.Vector3()).length(), 1e-6);

  pivot.position.copy(rawCenter).negate();
  const baseScale = 2 / rawSize;
  root.scale.setScalar(baseScale);
  root.updateMatrixWorld(true);
  return baseScale;
}

export interface SafeRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface RelativeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HudRects {
  dock?: RelativeRect | null;
  detail?: RelativeRect | null;
  actions?: RelativeRect | null;
  status?: RelativeRect | null;
  buttons?: RelativeRect | null;
}

/**
 * 根据舞台内真实可见的悬浮 HUD 面板（结构索引、详情抽屉、底部操作区、状态胶囊、3D 工具条）
 * 测算出未被遮挡的净空白矩形（相对于 `.heart-host` 左上角）。
 */
export function computeHudSafeRect(hostWidth: number, hostHeight: number, hud: HudRects): SafeRect {
  const w = Math.max(1, hostWidth);
  const h = Math.max(1, hostHeight);
  const safe: SafeRect = {
    left: 12,
    right: Math.max(13, w - 12),
    top: 40,
    bottom: Math.max(41, h - 36),
  };

  if (hud.dock && hud.dock.width > 0 && hud.dock.height > 0) {
    if (hud.dock.width > w * 0.5) {
      // 窄屏/分屏顶部三栏索引
      safe.top = Math.max(safe.top, hud.dock.y + hud.dock.height);
    } else {
      // 桌面左侧索引
      safe.left = Math.max(safe.left, hud.dock.x + hud.dock.width);
    }
  }

  const detailAtBottom = Boolean(hud.detail && hud.detail.width > w * 0.5 && hud.detail.height > 0);
  if (hud.detail && hud.detail.width > 0 && hud.detail.height > 0) {
    if (detailAtBottom) {
      // 窄屏/分屏底部详情抽屉
      safe.bottom = Math.min(safe.bottom, hud.detail.y);
    } else {
      // 桌面右侧详情栏
      safe.right = Math.min(safe.right, hud.detail.x);
    }
  }

  if (!detailAtBottom) {
    if (hud.actions && hud.actions.width > 0 && hud.actions.height > 0) {
      safe.bottom = Math.min(safe.bottom, hud.actions.y);
    }
    if (hud.status && hud.status.width > 0 && hud.status.height > 0) {
      safe.bottom = Math.min(safe.bottom, hud.status.y);
    }
  }

  if (hud.buttons && hud.buttons.width > 0 && hud.buttons.height > 0) {
    if (hud.buttons.height > hud.buttons.width) {
      // 中窄屏右侧竖排工具条
      safe.right = Math.min(safe.right, hud.buttons.x);
    } else if (hud.buttons.y < 88) {
      // 窄屏详情态右上角横排工具条
      safe.top = Math.max(safe.top, hud.buttons.y + hud.buttons.height);
    }
  }

  return safe;
}

export interface StageFraming {
  offsetX: number;
  offsetY: number;
  safeWidth: number;
  safeHeight: number;
}

/**
 * 在 100% 全视口无裁切画布上，根据可见 HUD 浮层围出的安全区，
 * 计算 Three.js `camera.setViewOffset` 所需的投影偏移与有效可视宽高：
 * - 初始取景自动落在安全区正中，不与顶部/侧边索引或底部按钮打架；
 * - 放大或平移时模型仍可在整块全屏画布内自由铺展，没有任何矩形裁切框。
 */
export function computeStageFraming(
  viewportWidth: number,
  viewportHeight: number,
  safe: SafeRect,
): StageFraming {
  const safeWidth = Math.max(120, Math.min(viewportWidth, safe.right - safe.left));
  const safeHeight = Math.max(120, Math.min(viewportHeight, safe.bottom - safe.top));
  const safeCenterX = (safe.left + safe.right) / 2;
  const safeCenterY = (safe.top + safe.bottom) / 2;
  return {
    offsetX: viewportWidth / 2 - safeCenterX,
    offsetY: viewportHeight / 2 - safeCenterY,
    safeWidth,
    safeHeight,
  };
}

/**
 * 基于真实 8 顶点屏幕投影迭代求解最佳相机距离，确保三维模型无论在宽屏、分屏还是详情抽屉态，
 * 投影后的实际宽高都精确落在安全可视区的 `targetFill`（默认 62%）以内，四边留出均衡呼吸边距。
 */
export function fitDistanceToSafeZone(
  box: THREE.Box3,
  camera: THREE.PerspectiveCamera,
  azimuth: number,
  viewportWidth: number,
  viewportHeight: number,
  safeWidth: number,
  safeHeight: number,
  targetFill = 0.62,
): number {
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  const heightFrac = Math.max(0.2, safeHeight / Math.max(1, viewportHeight));
  const widthFrac = Math.max(0.2, safeWidth / Math.max(1, viewportWidth));

  let distance =
    Math.max(
      size.z / 2 / (tanHalf * targetFill * heightFrac),
      Math.max(size.x, size.y) /
        2 /
        (tanHalf * Math.max(camera.aspect, 0.4) * targetFill * widthFrac),
    ) +
    size.y * 0.55;

  const corners = [
    new THREE.Vector3(box.min.x, box.min.y, box.min.z),
    new THREE.Vector3(box.min.x, box.min.y, box.max.z),
    new THREE.Vector3(box.min.x, box.max.y, box.min.z),
    new THREE.Vector3(box.min.x, box.max.y, box.max.z),
    new THREE.Vector3(box.max.x, box.min.y, box.min.z),
    new THREE.Vector3(box.max.x, box.min.y, box.max.z),
    new THREE.Vector3(box.max.x, box.max.y, box.min.z),
    new THREE.Vector3(box.max.x, box.max.y, box.max.z),
  ];
  const probe = new THREE.Vector3();
  const targetNdcW = 2 * widthFrac * targetFill;
  const targetNdcH = 2 * heightFrac * targetFill;

  for (let step = 0; step < 4; step += 1) {
    camera.position.set(
      center.x - distance * Math.sin(azimuth),
      center.y - distance * Math.cos(azimuth),
      center.z,
    );
    camera.lookAt(center);
    camera.updateMatrixWorld(true);

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const corner of corners) {
      probe.copy(corner).project(camera);
      minX = Math.min(minX, probe.x);
      maxX = Math.max(maxX, probe.x);
      minY = Math.min(minY, probe.y);
      maxY = Math.max(maxY, probe.y);
    }

    const spanX = Math.max(1e-4, maxX - minX);
    const spanY = Math.max(1e-4, maxY - minY);
    const scaleRatio = Math.max(spanX / targetNdcW, spanY / targetNdcH);
    if (Math.abs(scaleRatio - 1) < 0.015) break;
    distance *= scaleRatio;
  }

  return distance;
}
