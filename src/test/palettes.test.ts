import * as THREE from "three";
import { describe, expect, it } from "vitest";
import rawManifest from "../../public/assets/circulation/manifest.json";
import {
  computeHudSafeRect,
  computeStageFraming,
  createSmoothAuricleGeometry,
  ensureProceduralUVs,
  fitDistanceToSafeZone,
  makeMyocardiumBumpTexture,
  normalizeHeartRig,
} from "../data/bioSurface";
import { assertHeartManifest } from "../data/heartScene";
import {
  MEDICAL_PALETTE,
  REFERENCE_HEART_PARTS,
  SMOOTH_HEART_BINDINGS,
  STUMP_OWNER_MAP,
  resolveStructureColor,
} from "../data/palettes";
import { shippedCatalog } from "./fixtures";

assertHeartManifest(rawManifest);
const manifest = rawManifest;

describe("双套解剖配色与平滑网格映射（palettes）", () => {
  it("医学写实色覆盖全部 9 个目录结构，教学分区色原样保留 structures.json 配色", () => {
    expect(shippedCatalog.structures).toHaveLength(9);
    for (const s of shippedCatalog.structures) {
      const medical = resolveStructureColor(s, "medical");
      const teaching = resolveStructureColor(s, "teaching");
      expect(medical).toMatch(/^#[0-9a-f]{6}$/i);
      expect(medical).toBe(MEDICAL_PALETTE[s.id]);
      expect(teaching).toBe(s.color);
    }
    // 肺静脉在写实色下应为温润粉红（富氧血），而非教学分区色的草绿色
    const pv = shippedCatalog.structures.find((s) => s.id === "pv");
    expect(pv).toBeDefined();
    if (pv) {
      expect(resolveStructureColor(pv, "medical")).toBe("#e0757c");
      expect(resolveStructureColor(pv, "teaching")).not.toBe("#e0757c");
    }
  });

  it("所有平滑网格路径与附属血管均在 circulation/manifest.json 中真实登记", () => {
    const manifestFiles = new Set(manifest.parts.map((p) => `assets/${p.file}`));

    for (const s of shippedCatalog.structures) {
      const files = SMOOTH_HEART_BINDINGS[s.id];
      expect(files).toBeDefined();
      if (s.id === "lxa") {
        expect(files).toHaveLength(0);
      } else {
        expect(files?.length).toBeGreaterThan(0);
        for (const f of files ?? []) {
          expect(manifestFiles.has(f)).toBe(true);
        }
      }
    }

    // 肺静脉完整绑定左/右上、左/右下 4 根支干
    expect(SMOOTH_HEART_BINDINGS.pv).toHaveLength(4);

    for (const ref of REFERENCE_HEART_PARTS) {
      expect(manifestFiles.has(ref.file)).toBe(true);
    }

    const structureIds = new Set(shippedCatalog.structures.map((s) => s.id));
    for (const stump of manifest.stumps) {
      const owner = STUMP_OWNER_MAP[stump.part];
      expect(owner).toBeDefined();
      if (owner) {
        expect(structureIds.has(owner)).toBe(true);
      }
    }
  });
});

describe("程序化心肌肌理与平滑左心耳几何（bioSurface）", () => {
  it("ensureProceduralUVs 为无 UV 几何体生成有限且范围合理的连续 UV", () => {
    const box = new THREE.BoxGeometry(20, 30, 40);
    box.deleteAttribute("uv");
    expect(box.getAttribute("uv")).toBeUndefined();

    ensureProceduralUVs(box);
    const uv = box.getAttribute("uv");
    expect(uv).toBeDefined();
    expect(uv?.itemSize).toBe(2);
    expect(uv?.count).toBe(box.getAttribute("position")?.count);

    for (let i = 0; i < (uv?.count ?? 0); i += 1) {
      expect(Number.isFinite(uv?.getX(i))).toBe(true);
      expect(Number.isFinite(uv?.getY(i))).toBe(true);
    }
    box.dispose();
  });

  it("createSmoothAuricleGeometry 生成带平滑法线与 UV 的高细分左心耳雕塑网格", () => {
    const la = manifest.parts.find((p) => p.id === "atrium-wall-left");
    const pa = manifest.parts.find((p) => p.id === "pulmonary-trunk");
    expect(la).toBeDefined();
    expect(pa).toBeDefined();

    if (la && pa) {
      const geom = createSmoothAuricleGeometry(la.bounds, pa.bounds);
      const pos = geom.getAttribute("position");
      const normal = geom.getAttribute("normal");
      const uv = geom.getAttribute("uv");

      expect(pos.count).toBeGreaterThan(1000);
      expect(normal.count).toBe(pos.count);
      expect(uv.count).toBe(pos.count);

      geom.computeBoundingBox();
      const size = geom.boundingBox?.getSize(new THREE.Vector3());
      expect(size?.x).toBeGreaterThan(10);
      expect(size?.y).toBeGreaterThan(20);
      expect(size?.z).toBeGreaterThan(10);
      geom.dispose();
    }
  });

  it("makeMyocardiumBumpTexture 创建可平铺的 128×128 CanvasTexture", () => {
    const tex = makeMyocardiumBumpTexture();
    expect(tex.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.wrapT).toBe(THREE.RepeatWrapping);
    const image = tex.image;
    expect(image.width).toBe(128);
    expect(image.height).toBe(128);
    tex.dispose();
  });

  it("normalizeHeartRig 在 BP3D 大毫米偏移下归零并在心跳缩放和旋转后仍居中于原点", () => {
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    root.add(pivot);

    // 模拟真实 BP3D 心脏世界毫米坐标偏移（z ≈ 1229 mm）
    const boxGeo = new THREE.BoxGeometry(116, 123, 129);
    boxGeo.translate(21, -115, 1229);
    pivot.add(new THREE.Mesh(boxGeo));

    const baseScale = normalizeHeartRig(root, pivot);
    expect(baseScale).toBeGreaterThan(0);

    // 初始归一化居中于原点，对角线长约 2
    const initialBox = new THREE.Box3().setFromObject(root);
    const initialCenter = initialBox.getCenter(new THREE.Vector3());
    expect(initialCenter.length()).toBeLessThan(1e-4);
    expect(initialBox.getSize(new THREE.Vector3()).length()).toBeCloseTo(2, 3);

    // 心跳峰值缩放（1.015x）并绕 Z 轴旋转 90° 后，质心依然锁在原点，绝不飞出画面
    root.scale.setScalar(baseScale * 1.015);
    root.rotation.z = Math.PI / 2;
    root.updateMatrixWorld(true);
    const pulsedCenter = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
    expect(pulsedCenter.length()).toBeLessThan(1e-4);

    boxGeo.dispose();
  });

  it("computeStageFraming 能把原点精准投射到 HUD 安全区正中", () => {
    const width = 650;
    const height = 780;
    const safe = { left: 16, right: 634, top: 240, bottom: 660 };
    const framing = computeStageFraming(width, height, safe);
    expect(framing.safeWidth).toBe(618);
    expect(framing.safeHeight).toBe(420);

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.01, 100);
    camera.up.set(0, 0, 1);
    camera.position.set(0, -4, 0);
    camera.lookAt(0, 0, 0);
    camera.setViewOffset(width, height, framing.offsetX, framing.offsetY, width, height);
    camera.updateMatrixWorld(true);

    const projected = new THREE.Vector3(0, 0, 0).project(camera);
    const screenX = ((projected.x + 1) / 2) * width;
    const screenY = ((1 - projected.y) / 2) * height;
    expect(screenX).toBeCloseTo((safe.left + safe.right) / 2, 2);
    expect(screenY).toBeCloseTo((safe.top + safe.bottom) / 2, 2);
  });

  it("fitDistanceToSafeZone 将心脏 8 顶点精确收束在安全区目标占比内，留足上下边距", () => {
    const width = 700;
    const height = 800;
    const safe = { left: 16, right: 644, top: 58, bottom: 356 };
    const framing = computeStageFraming(width, height, safe);
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.01, 100);
    camera.up.set(0, 0, 1);
    camera.setViewOffset(width, height, framing.offsetX, framing.offsetY, width, height);

    const heartBox = new THREE.Box3(
      new THREE.Vector3(-0.55, -0.58, -0.61),
      new THREE.Vector3(0.55, 0.58, 0.61),
    );
    const dist = fitDistanceToSafeZone(
      heartBox,
      camera,
      (7 * Math.PI) / 180,
      width,
      height,
      framing.safeWidth,
      framing.safeHeight,
      0.64,
    );
    expect(dist).toBeGreaterThan(5);

    // 验证所有 8 个顶点严格落在安全区内，且高度占比贴近 64%
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const x of [heartBox.min.x, heartBox.max.x]) {
      for (const y of [heartBox.min.y, heartBox.max.y]) {
        for (const z of [heartBox.min.z, heartBox.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(camera);
          const sy = ((1 - p.y) / 2) * height;
          minY = Math.min(minY, sy);
          maxY = Math.max(maxY, sy);
        }
      }
    }
    expect(minY).toBeGreaterThan(safe.top + 30);
    expect(maxY).toBeLessThan(safe.bottom - 30);
    expect((maxY - minY) / framing.safeHeight).toBeCloseTo(0.64, 1);
  });

  it("computeHudSafeRect 与 74% 包围盒填充在主界面和收起 CT 后的介绍界面均把心脏居中控制在净空白区约 70%", () => {
    // 1. 分屏主界面（750×820）：上方三栏索引 + 下方状态条与操作按钮 + 右侧竖排工具条
    const overviewSafe = computeHudSafeRect(750, 820, {
      dock: { x: 12, y: 50, width: 726, height: 178 },
      status: { x: 200, y: 696, width: 350, height: 22 },
      actions: { x: 12, y: 719, width: 726, height: 38 },
      buttons: { x: 697, y: 318, width: 41, height: 282 },
    });
    expect(overviewSafe).toEqual({ left: 12, right: 697, top: 228, bottom: 696 });

    // 2. 分屏收起 CT 后的介绍界面（750×820）：右上横排工具条 + 底部结构详情抽屉
    const detailSafe = computeHudSafeRect(750, 820, {
      detail: { x: 12, y: 398, width: 726, height: 385 },
      buttons: { x: 456, y: 11, width: 282, height: 41 },
    });
    expect(detailSafe).toEqual({ left: 12, right: 738, top: 52, bottom: 398 });

    // 验证介绍界面上半空白区中心投影与 75% 包围盒占比（折算心脏实心轮廓 ~70%，绝不落入底部详情抽屉）
    const framing = computeStageFraming(750, 820, detailSafe);
    const camera = new THREE.PerspectiveCamera(35, 750 / 820, 0.01, 100);
    camera.up.set(0, 0, 1);
    camera.setViewOffset(750, 820, framing.offsetX, framing.offsetY, 750, 820);
    const heartBox = new THREE.Box3(
      new THREE.Vector3(-0.546, -0.578, -0.606),
      new THREE.Vector3(0.546, 0.578, 0.606),
    );
    const dist = fitDistanceToSafeZone(
      heartBox,
      camera,
      (7 * Math.PI) / 180,
      750,
      820,
      framing.safeWidth,
      framing.safeHeight,
      0.75,
    );
    expect(dist).toBeGreaterThan(5);

    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const x of [heartBox.min.x, heartBox.max.x]) {
      for (const y of [heartBox.min.y, heartBox.max.y]) {
        for (const z of [heartBox.min.z, heartBox.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(camera);
          const sy = ((1 - p.y) / 2) * 820;
          minY = Math.min(minY, sy);
          maxY = Math.max(maxY, sy);
        }
      }
    }
    expect(minY).toBeGreaterThan(detailSafe.top + 25);
    expect(maxY).toBeLessThan(detailSafe.bottom - 25);
    expect((maxY - minY) / framing.safeHeight).toBeCloseTo(0.75, 1);

    // 3. 宽屏桌面介绍界面（1280×820）：左索引 + 右详情 + 底部中央状态条互不遮挡
    const desktopDetailSafe = computeHudSafeRect(1280, 820, {
      dock: { x: 16, y: 162, width: 320, height: 496 },
      detail: { x: 872, y: 16, width: 392, height: 684 },
      status: { x: 480, y: 698, width: 320, height: 22 },
      buttons: { x: 886, y: 712, width: 280, height: 40 },
    });
    expect(desktopDetailSafe).toEqual({ left: 336, right: 872, top: 40, bottom: 698 });
  });
});
