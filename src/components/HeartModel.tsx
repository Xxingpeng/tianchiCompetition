import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  computeHudSafeRect,
  computeStageFraming,
  ensureProceduralUVs,
  fitDistanceToSafeZone,
  makeMyocardiumBumpTexture,
  normalizeHeartRig,
  type RelativeRect,
  type SafeRect,
} from "../data/bioSurface";
import {
  faceTurnAngle,
  focusMaterialState,
  focusedColor,
  isTap,
  partColor,
  viewerCommandForKey,
} from "../data/heart";
import { fetchHeartManifest, type HeartManifest, type Vec3 } from "../data/heartScene";
import {
  REFERENCE_HEART_PARTS,
  REFERENCE_PART_COLORS,
  SMOOTH_HEART_BINDINGS,
  STUMP_OWNER_MAP,
  type ColorTheme,
} from "../data/palettes";
import { hasWebGL } from "../data/webgl";
import type { StructureRecord } from "../types";

type Status = { kind: "loading" } | { kind: "ready" } | { kind: "failed"; reason: string };

interface Props {
  structures: StructureRecord[];
  selectedId: string | null;
  onSelect: (structure: StructureRecord) => void;
  /** 首次点过结构后，模型下方的操作提示就收起，不再回来。 */
  hintDismissed?: boolean;
  /** 从索引点选结构时递增的令牌：把该部件转到正面并追随打光。 */
  turn?: { id: string; token: number } | null;
  /** 左侧索引悬停时同步高亮 3D 部件轮廓。 */
  externalHoveredId?: string | null;
  /** 当前解剖配色模式（医学写实色 / 教学分区色）。 */
  colorTheme?: ColorTheme;
  onToggleTheme?: () => void;
  /** 外部布局状态签名（详情/CT/助手显隐变化时触发重新居中与定距）。 */
  layoutKey?: string;
  /** CT 抽屉等全屏浮层遮挡期间暂停安全区测算，避免对 visibility:hidden 的面板误取景。 */
  overlayActive?: boolean;
}

interface SyncAppearanceOptions {
  selectedId: string | null;
  hoveredId: string | null;
  xrayOverview: boolean;
  colorById: ReadonlyMap<string, string>;
  theme: ColorTheme;
}

interface SceneApi {
  dolly: (factor: number) => void;
  orbit: (left: number, up: number) => void;
  reset: () => void;
  refit: (force?: boolean) => void;
  syncAppearance: (options: SyncAppearanceOptions) => void;
  turnTo: (id: string | null) => void;
  setPulse: (enabled: boolean) => void;
  setSpotlight: (enabled: boolean) => void;
  setDragMode: (mode: "rotate" | "pan") => void;
}

const MAX_BUFFER = 2048;
const NO_WEBGL = "当前环境不支持 WebGL，整体 3D 视图已停用。";
const HOME_FOV = 35;
// 8 顶点包围盒占净空白区约 66%–70%，折算心尖与血管收窄后的实际视觉轮廓更接近首屏舒适尺寸。
const HOME_SAFE_FILL = 0.66;
const HOME_DETAIL_FILL = 0.7;
const HOME_AZIMUTH = (7 * Math.PI) / 180;
const SPOT_INTENSITY = 2.85;
const SPOT_AMBIENT = 0.82;
const SPOT_ANGLE = 0.34;
const SPOT_FOLLOW_ANGLE = 0.24;
const FOLLOW_MS = 600;
const TURN_MS = 800;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const BEAT_PERIOD_MS = 60_000 / 72;
const LUB_GAIN = 0.015;
const DUB_GAIN = 0.007;

const MUSCULAR_IDS = new Set(["myo", "la", "ra", "lv", "rv", "lxa"]);

function prefersReducedMotion(): boolean {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

function beatBump(phase: number, center: number, width: number): number {
  const distance = Math.abs(phase - center);
  if (distance >= width) return 0;
  return 0.5 * (1 + Math.cos((Math.PI * distance) / width));
}

function pulseScaleAt(elapsedMs: number): number {
  const phase = (elapsedMs % BEAT_PERIOD_MS) / BEAT_PERIOD_MS;
  return 1 + LUB_GAIN * beatBump(phase, 0.16, 0.1) + DUB_GAIN * beatBump(phase, 0.4, 0.08);
}

function toVec3(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v[0], v[1], v[2]);
}

function createLightweightBioMaterial(
  baseColorHex: string,
  bumpMap: THREE.Texture | null,
  isMuscular: boolean,
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(baseColorHex),
    roughness: isMuscular ? 0.38 : 0.3,
    metalness: 0.02,
    clearcoat: isMuscular ? 0.32 : 0.38,
    clearcoatRoughness: isMuscular ? 0.26 : 0.2,
    sheen: 0.36,
    sheenColor: new THREE.Color(baseColorHex).offsetHSL(0, 0.05, 0.24),
    bumpMap: isMuscular ? bumpMap : null,
    bumpScale: isMuscular ? 0.011 : 0,
    side: THREE.DoubleSide,
  });
}

function applyAlphaHash(material: THREE.Material, enabled: boolean): void {
  if (material.alphaHash === enabled) return;
  material.alphaHash = enabled;
  material.needsUpdate = true;
}

/**
 * 首页高精度平滑 3D 心脏：
 * - 采用 BP3D 平滑解剖网格（无 96³ 体素台阶纹），整合完整 4 支肺静脉、上/下腔静脉、冠状血管网与空心大血管管口；
 * - 左心耳与其它部件一样来自同一份标注体素的网格；
 * - 支持程序化心肌纤维凹凸肌理、X 光半透明聚焦、全景心腔透视开关与写实色/分区色即时切换。
 */
export function HeartModel({
  structures,
  selectedId,
  onSelect,
  hintDismissed = false,
  turn = null,
  externalHoveredId = null,
  colorTheme = "medical",
  onToggleTheme,
  layoutKey = "",
  overlayActive = false,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const supported = useMemo(() => hasWebGL(), []);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pulseEnabled, setPulseEnabled] = useState(() => !prefersReducedMotion());
  const [spotEnabled, setSpotlightEnabled] = useState(true);
  const [xrayOverview, setXrayOverview] = useState(false);
  const [dragMode, setDragMode] = useState<"rotate" | "pan">("rotate");

  const apiRef = useRef<SceneApi | null>(null);
  const onSelectRef = useRef(onSelect);
  const structuresRef = useRef(structures);
  const xrayRef = useRef(xrayOverview);
  const selectedIdRef = useRef(selectedId);
  const dragModeRef = useRef(dragMode);
  const overlayActiveRef = useRef(overlayActive);

  // 仅当结构集合本身变化时才重新加载 GLB；切换配色只走材质热更新（0 网络请求）。
  const structureKey = useMemo(
    () => structures.map((s) => `${s.id}:${s.mesh}`).join("|"),
    [structures],
  );
  const colorById = useMemo(() => new Map(structures.map((s) => [s.id, s.color])), [structures]);

  useEffect(() => {
    onSelectRef.current = onSelect;
    structuresRef.current = structures;
    xrayRef.current = xrayOverview;
    selectedIdRef.current = selectedId;
    dragModeRef.current = dragMode;
    overlayActiveRef.current = overlayActive;
  }, [onSelect, structures, xrayOverview, selectedId, dragMode, overlayActive]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.heartPulse = pulseEnabled ? "on" : "off";
    return () => {
      delete root.dataset.heartPulse;
    };
  }, [pulseEnabled]);

  useEffect(() => {
    const host = hostRef.current;
    if (!supported || !host) return;
    const initialStructures = structuresRef.current;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (error: unknown) {
      let aborted = false;
      const reason = `3D 渲染上下文初始化失败：${error instanceof Error ? error.message : String(error)}`;
      queueMicrotask(() => {
        if (!aborted) setStatus({ kind: "failed", reason });
      });
      return () => {
        aborted = true;
      };
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    host.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(HOME_FOV, 1, 0.01, 100);
    camera.up.set(0, 0, 1);

    // 冷暖双色半球光 + 主聚光灯 + 背部轮廓补光：消除暗部死黑并凸显湿润心外膜高光。
    const ambient = new THREE.HemisphereLight(0xdbeafe, 0x3b181f, SPOT_AMBIENT);
    scene.add(ambient);

    const spot = new THREE.SpotLight(0xfff3e2, SPOT_INTENSITY, 0, SPOT_ANGLE, 0.65, 0);
    spot.position.set(-1.5, -3.4, 2.2);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.camera.near = 1;
    spot.shadow.camera.far = 12;
    spot.shadow.bias = -0.0005;
    spot.shadow.normalBias = 0.02;
    scene.add(spot);
    scene.add(spot.target);

    const rim = new THREE.DirectionalLight(0xa5c4eb, 0.62);
    rim.position.set(1.2, 1.1, -0.6);
    scene.add(rim);

    const dust = makeDust(spot.position, spot.target.position, SPOT_ANGLE);
    scene.add(dust);

    const root = new THREE.Group();
    const pivot = new THREE.Group();
    root.add(pivot);
    scene.add(root);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.panSpeed = 1.05;
    controls.rotateSpeed = 0.88;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    let userMoved = false;
    controls.addEventListener("change", () => renderer.render(scene, camera));

    function setDragModeInternal(mode: "rotate" | "pan"): void {
      if (mode === "pan") {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.ROTATE,
        };
        controls.touches = {
          ONE: THREE.TOUCH.PAN,
          TWO: THREE.TOUCH.DOLLY_ROTATE,
        };
        renderer.domElement.style.cursor = "grab";
      } else {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.PAN,
        };
        controls.touches = {
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
        renderer.domElement.style.cursor = "";
      }
    }

    const myoBump = makeMyocardiumBumpTexture();
    const materials = new Map<string, THREE.MeshPhysicalMaterial[]>();
    const structureMeshes = new Map<string, THREE.Mesh[]>();
    const ghostMaterials = new Map<string, THREE.MeshBasicMaterial>();
    const ghosts = new Map<string, THREE.Mesh[]>();

    // 附属解剖层（冠状动脉、冠状窦、上下腔静脉）与空心血管断口材质
    const coronaryMeshes: {
      kind: "arteries" | "sinus";
      material: THREE.MeshPhysicalMaterial;
      meshes: THREE.Mesh[];
    }[] = [];
    const venaCavaMaterials: THREE.MeshPhysicalMaterial[] = [];
    const stumpGroups: {
      ownerId: string;
      rimMaterial: THREE.MeshStandardMaterial;
      sleeveMaterial: THREE.MeshStandardMaterial;
      lumenMaterial: THREE.MeshStandardMaterial;
      group: THREE.Group;
    }[] = [];

    let ready = false;
    let baseScale = 1;
    let pulseOn = false;
    let pulseFrame = 0;
    let pulseStartedAt = 0;
    let lastPulsePaint = 0;

    function paintPulse(now: number): void {
      const scale = baseScale * pulseScaleAt(now - pulseStartedAt);
      root.scale.setScalar(scale);
      renderer.render(scene, camera);
    }

    function pulseStep(now: number): void {
      if (!pulseOn) return;
      if (now - lastPulsePaint >= 33) {
        lastPulsePaint = now;
        paintPulse(now);
      }
      pulseFrame = requestAnimationFrame(pulseStep);
    }

    function setPulse(enabled: boolean): void {
      if (!ready || enabled === pulseOn) return;
      if (enabled) {
        pulseOn = true;
        pulseStartedAt = performance.now();
        lastPulsePaint = 0;
        pulseFrame = requestAnimationFrame(pulseStep);
        return;
      }
      pulseOn = false;
      cancelAnimationFrame(pulseFrame);
      root.scale.setScalar(baseScale);
      renderer.render(scene, camera);
    }

    function measureSafeRect(hostNode: HTMLElement): SafeRect {
      const hostRect = hostNode.getBoundingClientRect();
      const w = Math.max(1, hostRect.width);
      const h = Math.max(1, hostRect.height);
      const shell = hostNode.closest(".scene-shell");
      if (!shell) return computeHudSafeRect(w, h, {});

      const visibleRelativeRect = (el: Element | null): RelativeRect | null => {
        if (!(el instanceof HTMLElement)) return null;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") return null;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return null;
        return {
          x: r.left - hostRect.left,
          y: r.top - hostRect.top,
          width: r.width,
          height: r.height,
        };
      };

      return computeHudSafeRect(w, h, {
        dock: visibleRelativeRect(shell.querySelector(".scene-dock")),
        detail: visibleRelativeRect(shell.querySelector(".detail-panel")),
        actions: visibleRelativeRect(shell.querySelector(".scene-actions")),
        status: visibleRelativeRect(shell.querySelector(".heart-status")),
        buttons: visibleRelativeRect(shell.querySelector(".heart-buttons")),
        // 助手是 .scene-shell 的兄弟节点，打开时可能盖住心脏右下角。
        assistant: visibleRelativeRect(document.querySelector(".assistant-panel")),
      });
    }

    function applyCameraViewOffset(hostNode: HTMLElement): {
      safeWidth: number;
      safeHeight: number;
    } {
      const width = Math.max(1, hostNode.clientWidth);
      const height = Math.max(1, hostNode.clientHeight);
      const framing = computeStageFraming(width, height, measureSafeRect(hostNode));
      // 首页没有详情/助手时，取景以整页中心为准而不是“左栏右侧剩余区”的中心；
      // 有面板时仍退回安全区中心，避免心脏钻到面板下面。
      const panelOpen = [".detail-panel", ".assistant-panel"].some((selector) => {
        const node = document.querySelector(selector);
        return node instanceof HTMLElement && node.getBoundingClientRect().width > 0;
      });
      const offsetX = panelOpen ? framing.offsetX : 0;
      camera.aspect = width / height;
      if (Math.abs(offsetX) > 1 || Math.abs(framing.offsetY) > 1) {
        camera.setViewOffset(width, height, offsetX, framing.offsetY, width, height);
      } else {
        camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
      return { safeWidth: framing.safeWidth, safeHeight: framing.safeHeight };
    }

    function frameHome(): void {
      const node = hostRef.current;
      if (!node || overlayActiveRef.current) return;
      const box = new THREE.Box3().setFromObject(root);
      if (box.isEmpty()) return;
      const width = Math.max(1, node.clientWidth);
      const height = Math.max(1, node.clientHeight);
      const { safeWidth, safeHeight } = applyCameraViewOffset(node);
      const center = box.getCenter(new THREE.Vector3());
      const targetFill = safeHeight < height * 0.5 ? HOME_DETAIL_FILL : HOME_SAFE_FILL;
      const distance = fitDistanceToSafeZone(
        box,
        camera,
        HOME_AZIMUTH,
        width,
        height,
        safeWidth,
        safeHeight,
        targetFill,
      );
      camera.position.set(
        center.x - distance * Math.sin(HOME_AZIMUTH),
        center.y - distance * Math.cos(HOME_AZIMUTH),
        center.z,
      );
      controls.target.copy(center);
      controls.minDistance = distance / 5;
      controls.maxDistance = distance * 6;
      controls.update();
      renderer.render(scene, camera);
    }

    function resize(): void {
      const node = hostRef.current;
      if (!node) return;
      const width = Math.max(1, node.clientWidth);
      const height = Math.max(1, node.clientHeight);
      const dpr = window.devicePixelRatio || 1;
      renderer.setPixelRatio(Math.max(0.5, Math.min(dpr, MAX_BUFFER / Math.max(width, height))));
      renderer.setSize(width, height, false);
      if (overlayActiveRef.current) return;
      applyCameraViewOffset(node);
      if (!ready) return;
      if (userMoved) renderer.render(scene, camera);
      else frameHome();
    }

    const homeSpotTarget = new THREE.Vector3(0, 0, 0);
    const focusTargets = new Map<string, THREE.Vector3>();
    const tweenFrom = new THREE.Vector3();
    const tweenTo = new THREE.Vector3();
    let tweenFromAngle = SPOT_ANGLE;
    let tweenToAngle = SPOT_ANGLE;
    let tweenStart = 0;
    let tweenFrame = 0;
    let spotOn = true;
    let lastSelectedId: string | null = null;
    let turnFrame = 0;
    let spinFrom = 0;
    let spinTo = 0;
    let spinStart = 0;
    let turnAngleFrom = SPOT_ANGLE;
    let turnTarget: THREE.Vector3 | null = null;

    function paintFollow(): void {
      renderer.render(scene, camera);
    }

    function followFrame(now: number): void {
      const k = Math.min(1, (now - tweenStart) / FOLLOW_MS);
      const eased = k * k * (3 - 2 * k);
      spot.target.position.lerpVectors(tweenFrom, tweenTo, eased);
      spot.angle = tweenFromAngle + (tweenToAngle - tweenFromAngle) * eased;
      paintFollow();
      if (k < 1) tweenFrame = requestAnimationFrame(followFrame);
    }

    function aimSpot(id: string | null): void {
      const focus = id ? focusTargets.get(id) : undefined;
      const to = focus ? focus.clone().applyAxisAngle(Z_AXIS, root.rotation.z) : homeSpotTarget;
      const angle = focus ? SPOT_FOLLOW_ANGLE : SPOT_ANGLE;
      cancelAnimationFrame(tweenFrame);
      if (!spotOn) return;
      if (prefersReducedMotion()) {
        spot.target.position.copy(to);
        spot.angle = angle;
        paintFollow();
        return;
      }
      tweenFrom.copy(spot.target.position);
      tweenTo.copy(to);
      tweenFromAngle = spot.angle;
      tweenToAngle = angle;
      tweenStart = performance.now();
      tweenFrame = requestAnimationFrame(followFrame);
    }

    function turnStep(now: number): void {
      const k = Math.min(1, (now - spinStart) / TURN_MS);
      const eased = k * k * (3 - 2 * k);
      root.rotation.z = spinFrom + (spinTo - spinFrom) * eased;
      if (spotOn) {
        spot.angle = turnAngleFrom + (SPOT_FOLLOW_ANGLE - turnAngleFrom) * eased;
        if (turnTarget) {
          spot.target.position.copy(turnTarget).applyAxisAngle(Z_AXIS, root.rotation.z);
        }
      }
      renderer.render(scene, camera);
      if (k < 1) turnFrame = requestAnimationFrame(turnStep);
    }

    function turnTo(id: string | null): void {
      if (!ready || !id) return;
      const focus = focusTargets.get(id);
      if (!focus) return;
      const cameraDir = new THREE.Vector3().subVectors(camera.position, controls.target);
      const angle = faceTurnAngle(
        { x: focus.x, y: focus.y },
        { x: cameraDir.x, y: cameraDir.y },
        root.rotation.z,
      );
      if (angle === null) return;
      cancelAnimationFrame(tweenFrame);
      cancelAnimationFrame(turnFrame);
      if (Math.abs(angle - root.rotation.z) < 1e-3) {
        aimSpot(id);
        return;
      }
      turnTarget = focus;
      if (prefersReducedMotion()) {
        root.rotation.z = angle;
        if (spotOn) {
          spot.target.position.copy(focus).applyAxisAngle(Z_AXIS, angle);
          spot.angle = SPOT_FOLLOW_ANGLE;
        }
        renderer.render(scene, camera);
        return;
      }
      spinFrom = root.rotation.z;
      spinTo = angle;
      turnAngleFrom = spot.angle;
      spinStart = performance.now();
      turnFrame = requestAnimationFrame(turnStep);
    }

    function setSpotlight(enabled: boolean): void {
      if (enabled === spotOn) return;
      spotOn = enabled;
      spot.intensity = enabled ? SPOT_INTENSITY : 0;
      ambient.intensity = enabled ? SPOT_AMBIENT : 1.75;
      rim.intensity = enabled ? 0.62 : 1.25;
      dust.visible = enabled;
      if (enabled) aimSpot(lastSelectedId);
      else paintFollow();
    }

    function syncAppearance({
      selectedId: id,
      hoveredId: activeHoverId,
      xrayOverview: xray,
      colorById: palette,
      theme,
    }: SyncAppearanceOptions): void {
      const selectedChanged = lastSelectedId !== id;
      lastSelectedId = id;

      for (const [structureId, list] of materials) {
        const base = palette.get(structureId) ?? "#cc6b79";
        const tint = partColor(id, structureId, base);
        let matState = focusMaterialState(id, activeHoverId, structureId);

        // 全景心腔透视开启且未单选某结构时，把心肌外壳降为 0.32 覆盖率，露出内部左右心室与乳头肌。
        if (id === null && xray && structureId === "myo") {
          matState = {
            selected: false,
            transparent: false,
            opacity: activeHoverId === "myo" ? 0.5 : 0.32,
            depthWrite: true,
            alphaHash: true,
            emissiveHex: 0x000000,
            renderOrder: 1,
          };
        } else if (id === null && xray && (structureId === "lv" || structureId === "rv")) {
          matState = {
            ...matState,
            renderOrder: 2,
          };
        }

        for (const material of list) {
          material.color.set(tint);
          material.sheenColor.set(base).offsetHSL(0, 0.05, 0.24);
          if (material.transparent !== matState.transparent) {
            material.transparent = matState.transparent;
            material.needsUpdate = true;
          }
          applyAlphaHash(material, matState.alphaHash);
          material.opacity = matState.opacity;
          material.depthWrite = matState.depthWrite;
          material.emissive.setHex(matState.emissiveHex);
        }

        const ghostMat = ghostMaterials.get(structureId);
        if (ghostMat) ghostMat.color.set(focusedColor(base));

        const meshes = structureMeshes.get(structureId);
        if (meshes) {
          for (const mesh of meshes) mesh.renderOrder = matState.renderOrder;
        }
      }

      for (const [structureId, list] of ghosts) {
        const on = id === structureId;
        for (const ghost of list) ghost.visible = on;
      }

      const refColors = REFERENCE_PART_COLORS[theme];
      // 上下腔静脉跟随右心房状态
      const raState = focusMaterialState(id, activeHoverId, "ra");
      for (const mat of venaCavaMaterials) {
        mat.color.set(partColor(id, "ra", refColors.venaCava));
        if (mat.transparent !== raState.transparent) {
          mat.transparent = raState.transparent;
          mat.needsUpdate = true;
        }
        applyAlphaHash(mat, raState.alphaHash);
        mat.opacity = raState.opacity;
        mat.depthWrite = raState.depthWrite;
      }

      // 冠状动脉与冠状窦跟随心肌外壳透明度，避免透视心腔时遮挡视线
      const myoDimmed = (id !== null && id !== "myo") || (id === null && xray);
      for (const item of coronaryMeshes) {
        const hex = item.kind === "arteries" ? refColors.coronaryArteries : refColors.coronarySinus;
        item.material.color.set(id === null ? hex : partColor(id, "myo", hex));
        if (item.material.transparent !== false) {
          item.material.transparent = false;
          item.material.needsUpdate = true;
        }
        applyAlphaHash(item.material, myoDimmed);
        item.material.opacity = myoDimmed ? 0.35 : 1;
        item.material.depthWrite = true;
      }

      // 大血管空心断口随对应血管同步显隐/半透明退让；内壁与腔底取所属血管色的深浅两级
      for (const stump of stumpGroups) {
        const ownerBase =
          stump.ownerId === "ra" ? refColors.venaCava : (palette.get(stump.ownerId) ?? "#cf6a5c");
        const ownerState = focusMaterialState(id, activeHoverId, stump.ownerId);
        const ownerColor = new THREE.Color(ownerBase);
        stump.rimMaterial.color.copy(ownerColor).multiplyScalar(0.62);
        stump.sleeveMaterial.color.copy(ownerColor).multiplyScalar(0.3);
        stump.lumenMaterial.color.copy(ownerColor).multiplyScalar(0.14);

        stump.rimMaterial.opacity = ownerState.opacity;
        if (stump.rimMaterial.transparent !== ownerState.transparent) {
          stump.rimMaterial.transparent = ownerState.transparent;
          stump.rimMaterial.needsUpdate = true;
        }
        applyAlphaHash(stump.rimMaterial, ownerState.alphaHash);
        stump.rimMaterial.depthWrite = ownerState.depthWrite;

        const innerOpaque = ownerState.selected || id === null;
        for (const inner of [stump.sleeveMaterial, stump.lumenMaterial]) {
          inner.opacity = innerOpaque ? 1 : 0.25;
          if (inner.transparent) {
            inner.transparent = false;
            inner.needsUpdate = true;
          }
          applyAlphaHash(inner, !innerOpaque);
          inner.depthWrite = true;
        }
      }

      if (selectedChanged) aimSpot(id);
      else renderer.render(scene, camera);
    }

    apiRef.current = {
      dolly: (factor: number) => {
        userMoved = true;
        camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
        controls.update();
        renderer.render(scene, camera);
      },
      orbit: (left: number, up: number) => {
        userMoved = true;
        controls.rotateLeft(left);
        controls.rotateUp(up);
        controls.update();
        renderer.render(scene, camera);
      },
      reset: () => {
        userMoved = false;
        cancelAnimationFrame(turnFrame);
        root.rotation.z = 0;
        if (spotOn) aimSpot(lastSelectedId);
        frameHome();
      },
      refit: (force = false) => {
        if (!ready || overlayActiveRef.current) return;
        const node = hostRef.current;
        if (!node) return;
        if (force) {
          userMoved = false;
          if (selectedIdRef.current === null) {
            cancelAnimationFrame(turnFrame);
            root.rotation.z = 0;
          }
          frameHome();
        } else if (userMoved) {
          applyCameraViewOffset(node);
          renderer.render(scene, camera);
        } else {
          frameHome();
        }
      },
      syncAppearance,
      turnTo,
      setPulse,
      setSpotlight,
      setDragMode: setDragModeInternal,
    };

    const observer = new ResizeObserver(() => resize());
    observer.observe(host);
    resize();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    function pick(event: PointerEvent): string | null {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const intersections = raycaster.intersectObject(root, true);
      const hits: string[] = [];
      for (const item of intersections) {
        const data = item.object.userData as Record<string, unknown>;
        if (data.isGhost === true || data.isReference === true) continue;
        if (typeof data.structureId === "string") {
          hits.push(data.structureId);
        }
      }
      if (hits.length === 0) return null;
      // 当开启“心腔透视”或已选中左/右心室时，允许射线穿透外层心肌直接点选内部心室腔。
      const seeThroughMyo =
        xrayRef.current || selectedIdRef.current === "lv" || selectedIdRef.current === "rv";
      if (seeThroughMyo) {
        const inner = hits.find((id) => id !== "myo");
        if (inner) return inner;
      }
      return hits[0] ?? null;
    }

    let downX = 0;
    let downY = 0;
    let downId: string | null = null;
    let downButton = 0;

    function onPointerDown(event: PointerEvent): void {
      downX = event.clientX;
      downY = event.clientY;
      downButton = event.button;
      downId = event.button === 0 ? pick(event) : null;
      if (
        dragModeRef.current === "pan" ||
        event.button === 2 ||
        event.button === 1 ||
        event.shiftKey
      ) {
        renderer.domElement.style.cursor = "grabbing";
      }
    }

    function onPointerUp(event: PointerEvent): void {
      renderer.domElement.style.cursor = dragModeRef.current === "pan" ? "grab" : "";
      if (downButton !== 0) return;
      if (!isTap(event.clientX - downX, event.clientY - downY)) return;
      const id = pick(event) ?? downId;
      const structure = structuresRef.current.find((s) => s.id === id);
      if (structure) onSelectRef.current(structure);
    }

    function onPointerMove(event: PointerEvent): void {
      if ((event.buttons & 7) !== 0 && !isTap(event.clientX - downX, event.clientY - downY)) {
        userMoved = true;
      }
      if ((event.buttons & 7) !== 0) {
        if (dragModeRef.current === "pan" || (event.buttons & 6) !== 0 || event.shiftKey) {
          renderer.domElement.style.cursor = "grabbing";
        }
        return;
      }
      const id = pick(event);
      renderer.domElement.style.cursor =
        dragModeRef.current === "pan" ? "grab" : id ? "pointer" : "";
      setHoveredId((current) => (current === id ? current : id));
    }

    function onContextMenu(event: MouseEvent): void {
      event.preventDefault();
    }

    function onWheel(): void {
      userMoved = true;
    }

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("contextmenu", onContextMenu);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: true });

    let cancelled = false;
    const loader = new GLTFLoader();

    async function loadGltfGroup(url: string): Promise<THREE.Group> {
      const gltf = await loader.loadAsync(url);
      return gltf.scene;
    }

    function prepareMesh(
      mesh: THREE.Mesh,
      material: THREE.Material,
      structureId?: string,
      isReference = false,
    ): void {
      if (mesh.geometry.getAttribute("position")) {
        mesh.geometry.computeVertexNormals();
        ensureProceduralUVs(mesh.geometry);
      }
      mesh.material = material;
      if (structureId) mesh.userData.structureId = structureId;
      if (isReference) mesh.userData.isReference = true;
      mesh.castShadow = !isReference;
    }

    async function boot(): Promise<void> {
      const canUseSmooth = initialStructures.some((s) =>
        Object.hasOwn(SMOOTH_HEART_BINDINGS, s.id),
      );
      let manifest: HeartManifest | null = null;
      if (canUseSmooth) {
        try {
          manifest = await fetchHeartManifest();
        } catch {
          manifest = null;
        }
      }
      if (cancelled) return;

      // 1. 加载 1–9 号核心结构的高精度平滑网格
      const loadedParts = await Promise.all(
        initialStructures.map(async (structure) => {
          const smoothFiles = manifest ? SMOOTH_HEART_BINDINGS[structure.id] : undefined;
          if (smoothFiles && smoothFiles.length > 0) {
            const groups = await Promise.all(smoothFiles.map((file) => loadGltfGroup(`/${file}`)));
            const container = new THREE.Group();
            for (const g of groups) container.add(g);
            return { structure, part: container };
          }
          const fallbackGroup = await loadGltfGroup(`/${structure.mesh}`);
          return { structure, part: fallbackGroup };
        }),
      );

      // 2. 加载附属解剖细节（上下腔静脉残端 + 心外膜冠状动脉与冠状窦）
      const loadedRefs = manifest
        ? await Promise.all(
            REFERENCE_HEART_PARTS.map(async (spec) => ({
              spec,
              group: await loadGltfGroup(`/${spec.file}`),
            })),
          )
        : [];

      if (cancelled) {
        for (const { part } of loadedParts) dispose(part);
        for (const { group } of loadedRefs) dispose(group);
        myoBump.dispose();
        return;
      }

      for (const { structure, part } of loadedParts) {
        const isMuscular = MUSCULAR_IDS.has(structure.id);
        const material = createLightweightBioMaterial(structure.color, myoBump, isMuscular);
        const meshes: THREE.Mesh[] = [];
        part.traverse((child) => {
          if (child.type !== "Mesh") return;
          const mesh = child as THREE.Mesh;
          prepareMesh(mesh, material, structure.id, false);
          meshes.push(mesh);
        });

        // 心室腔内模轻微内缩 3%，避免与外层平滑心室壁内表面共面闪烁
        if (manifest && (structure.id === "lv" || structure.id === "rv")) {
          const innerBox = new THREE.Box3().setFromObject(part);
          if (!innerBox.isEmpty()) {
            const c = innerBox.getCenter(new THREE.Vector3());
            const inset = 0.97;
            part.scale.setScalar(inset);
            part.position.copy(c).multiplyScalar(1 - inset);
          }
        }

        const ghostMaterial = new THREE.MeshBasicMaterial({
          color: focusedColor(structure.color),
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          depthFunc: THREE.GreaterDepth,
          side: THREE.FrontSide,
        });
        const ghostMeshes: THREE.Mesh[] = [];
        for (const mesh of meshes) {
          const ghost = new THREE.Mesh(mesh.geometry, ghostMaterial);
          ghost.position.copy(mesh.position);
          ghost.quaternion.copy(mesh.quaternion);
          ghost.scale.copy(mesh.scale);
          ghost.visible = false;
          ghost.userData.isGhost = true;
          ghostMeshes.push(ghost);
          mesh.parent?.add(ghost);
        }

        structureMeshes.set(structure.id, meshes);
        ghostMaterials.set(structure.id, ghostMaterial);
        ghosts.set(structure.id, ghostMeshes);
        materials.set(structure.id, [material]);
        pivot.add(part);
      }

      // 装配上下腔静脉与心外膜冠状血管网
      for (const { spec, group } of loadedRefs) {
        if (spec.kind === "coronary") {
          const isArtery = spec.id === "coronary-arteries";
          const mat = createLightweightBioMaterial(isArtery ? "#e64848" : "#4e6ca8", null, false);
          mat.polygonOffset = true;
          mat.polygonOffsetFactor = -1;
          mat.polygonOffsetUnits = -1;
          const list: THREE.Mesh[] = [];
          group.traverse((child) => {
            if (child.type !== "Mesh") return;
            const mesh = child as THREE.Mesh;
            prepareMesh(mesh, mat, undefined, true);
            list.push(mesh);
          });
          coronaryMeshes.push({
            kind: isArtery ? "arteries" : "sinus",
            material: mat,
            meshes: list,
          });
          pivot.add(group);
        } else {
          const mat = createLightweightBioMaterial("#6377b0", null, false);
          group.traverse((child) => {
            if (child.type !== "Mesh") return;
            prepareMesh(child as THREE.Mesh, mat, spec.ownerStructureId, false);
          });
          venaCavaMaterials.push(mat);
          pivot.add(group);
        }
      }

      // 装配大血管断口空心暗腔（主动脉、肺动脉干、上/下腔静脉）
      if (manifest) {
        for (const stump of manifest.stumps) {
          const ownerId = STUMP_OWNER_MAP[stump.part] ?? "aorta";
          const radius = stump.radius;
          const thickness = Math.max(1.1, radius * 0.16);
          const depth = Math.max(2.0, radius * 0.34);
          const group = new THREE.Group();
          group.position.copy(toVec3(stump.center));
          group.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 0, 1),
            toVec3(stump.normal).normalize(),
          );

          const rimMaterial = new THREE.MeshStandardMaterial({
            color: 0x8a3a40,
            roughness: 0.55,
            metalness: 0,
            side: THREE.DoubleSide,
          });
          const sleeveMaterial = new THREE.MeshStandardMaterial({
            color: 0x2d1218,
            roughness: 0.86,
            metalness: 0,
            side: THREE.BackSide,
          });
          const lumenMaterial = new THREE.MeshStandardMaterial({
            color: 0x16070b,
            roughness: 0.92,
            metalness: 0,
            side: THREE.DoubleSide,
          });

          const ring = new THREE.Mesh(
            new THREE.RingGeometry(Math.max(0.2, radius - thickness), radius + 0.15, 40, 1),
            rimMaterial,
          );
          ring.userData.isReference = true;
          group.add(ring);

          const inner = new THREE.Mesh(
            new THREE.CylinderGeometry(
              Math.max(0.2, radius - thickness),
              Math.max(0.2, radius - thickness),
              depth,
              32,
              1,
              true,
            ),
            sleeveMaterial,
          );
          inner.rotation.x = Math.PI / 2;
          inner.position.z = -depth / 2;
          inner.userData.isReference = true;
          group.add(inner);

          const cap = new THREE.Mesh(
            new THREE.CircleGeometry(Math.max(0.2, radius - thickness), 40),
            lumenMaterial,
          );
          cap.position.z = -depth + 0.12;
          cap.userData.isReference = true;
          group.add(cap);

          stumpGroups.push({
            ownerId,
            rimMaterial,
            sleeveMaterial,
            lumenMaterial,
            group,
          });
          pivot.add(group);
        }
      }

      baseScale = normalizeHeartRig(root, pivot);

      for (const { structure, part } of loadedParts) {
        const partBox = new THREE.Box3().setFromObject(part);
        if (!partBox.isEmpty()) {
          focusTargets.set(structure.id, partBox.getCenter(new THREE.Vector3()));
        }
      }

      ready = true;
      resize();
      setStatus({ kind: "ready" });
    }

    void boot().catch((error: unknown) => {
      if (!cancelled) {
        setStatus({
          kind: "failed",
          reason: `部件网格加载失败：${error instanceof Error ? error.message : String(error)}`,
        });
      }
    });

    return () => {
      cancelled = true;
      pulseOn = false;
      cancelAnimationFrame(pulseFrame);
      cancelAnimationFrame(tweenFrame);
      cancelAnimationFrame(turnFrame);
      apiRef.current = null;
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      renderer.domElement.removeEventListener("wheel", onWheel);
      controls.dispose();
      myoBump.dispose();
      dispose(scene);
      renderer.forceContextLoss();
      renderer.dispose();
      host.replaceChildren();
    };
  }, [structureKey, supported]);

  const activeHoverId = hoveredId ?? externalHoveredId;

  useEffect(() => {
    apiRef.current?.syncAppearance({
      selectedId,
      hoveredId: activeHoverId,
      xrayOverview,
      colorById,
      theme: colorTheme,
    });
    apiRef.current?.setPulse(pulseEnabled);
    apiRef.current?.setSpotlight(spotEnabled);
    apiRef.current?.setDragMode(dragMode);
  }, [
    selectedId,
    activeHoverId,
    xrayOverview,
    colorById,
    colorTheme,
    pulseEnabled,
    spotEnabled,
    dragMode,
    status,
  ]);

  // 「总览 ↔ 详情」、助手/CT 抽屉或窗口尺寸引起可见安全区变化时，重算居中与视距；
  // 同一帧内的多次触发合并成一次 rAF，避免浮层过渡期间反复 frameHome 造成画面抖动。
  const hasDetail = selectedId !== null;
  useEffect(() => {
    if (status.kind !== "ready" || overlayActive) return;
    overlayActiveRef.current = false;

    let frame = 0;
    const refitNextFrame = (force: boolean): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!overlayActiveRef.current) apiRef.current?.refit(force);
      });
    };
    refitNextFrame(true);

    let hudObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      hudObserver = new ResizeObserver(() => refitNextFrame(false));
      const shell = hostRef.current?.closest(".scene-shell");
      const targets = [
        shell?.querySelector(".scene-dock"),
        shell?.querySelector(".detail-panel"),
        document.querySelector(".assistant-panel"),
      ];
      for (const node of targets) {
        if (node instanceof Element) hudObserver.observe(node);
      }
    }

    return () => {
      cancelAnimationFrame(frame);
      hudObserver?.disconnect();
    };
  }, [hasDetail, layoutKey, overlayActive, status]);

  useEffect(() => {
    if (status.kind !== "ready" || !turn) return;
    apiRef.current?.turnTo(turn.id);
  }, [turn, status]);

  const hovered = structures.find((s) => s.id === hoveredId) ?? null;
  const selected = structures.find((s) => s.id === selectedId) ?? null;
  const hero = useMemo(
    () =>
      structures.reduce<StructureRecord | null>(
        (best, item) => (!best || item.stats.voxels > best.stats.voxels ? item : best),
        null,
      ),
    [structures],
  );
  const degraded = !supported || status.kind === "failed";

  const handleViewerKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const command = viewerCommandForKey(event.key);
    if (!command || status.kind !== "ready") return;
    event.preventDefault();
    switch (command.type) {
      case "orbit":
        apiRef.current?.orbit(command.left, command.up);
        break;
      case "dolly":
        apiRef.current?.dolly(command.factor);
        break;
      case "reset":
        apiRef.current?.reset();
        break;
      case "toggle-xray":
        setXrayOverview((on) => !on);
        break;
      case "toggle-pulse":
        setPulseEnabled((on) => !on);
        break;
    }
  };

  return (
    <section className="heart-viewer" aria-labelledby="heart-heading">
      <h2 id="heart-heading">心脏整体形态</h2>
      <p className="heart-help" id="heart-help">
        左键拖拽旋转，右键或按住 Shift
        拖拽平移（也可点工具栏平移键切左键平移），滚轮缩放；把鼠标放到部件上显示名称，单击部件即选中该结构。从左侧索引点选结构时，
        整颗心脏会转到该部件正对相机并在该处打光。心脏以约 72
        次/分的节律轻微搏动，可随时暂停或恢复。聚焦画布后还可用方向键旋转、+ / − 缩放、R 复位、X
        透视、P 暂停搏动。{structures.length} 个部件来自同一份标注体素，颜色与三视图高亮一致。
      </p>

      {!supported && (
        <p role="status" className="heart-status">
          {NO_WEBGL}
        </p>
      )}

      {supported && (
        <>
          <div
            ref={hostRef}
            className="heart-host"
            hidden={status.kind === "failed"}
            tabIndex={0}
            role="group"
            aria-label="3D 心脏视图，可用键盘旋转与缩放"
            aria-describedby="heart-help"
            onKeyDown={handleViewerKeyDown}
            onPointerDown={(event) => event.currentTarget.focus()}
          />
          <p role="status" className="heart-status">
            {status.kind === "loading" && `正在合成高精度平滑心脏：载入解剖部件…`}
            {status.kind === "ready" && hovered && `悬停：${hovered.name}（${hovered.en_name}）`}
            {status.kind === "ready" &&
              !hovered &&
              selected &&
              `已高亮 ${selected.name}，其余部件 X 光半透明退让。`}
            {status.kind === "ready" &&
              !hovered &&
              !selected &&
              xrayOverview &&
              "已开启心腔透视：可直接观察并点选内部左心室（厚壁）与右心室。"}
            {status.kind === "ready" &&
              !hovered &&
              !selected &&
              !xrayOverview &&
              (dragMode === "pan"
                ? "当前为左键平移模式（右键旋转）；滚轮缩放，点右侧手形键切回旋转，单击部件看说明。"
                : hintDismissed
                  ? "左键旋转 · 右键/Shift 平移 · 滚轮缩放 · 单击部件看说明"
                  : "左键旋转 · 右键/Shift 平移 · 滚轮缩放 · 点右侧手形键也可切左键平移")}
            {status.kind === "failed" && status.reason}
          </p>
          {status.kind !== "failed" && (
            <div className="heart-buttons" role="toolbar" aria-label="3D 视图控制">
              <button
                type="button"
                aria-pressed={dragMode === "pan"}
                aria-label={dragMode === "pan" ? "切换为左键旋转" : "切换为左键平移"}
                title={
                  dragMode === "pan"
                    ? "当前：左键平移（点击切回左键旋转）"
                    : "左键平移模式（平时也可按右键或 Shift+左键平移）"
                }
                onClick={() => setDragMode((m) => (m === "pan" ? "rotate" : "pan"))}
              >
                <ToolIcon d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3" />
              </button>
              <button
                type="button"
                aria-label="放大"
                title="放大"
                onClick={() => apiRef.current?.dolly(0.8)}
              >
                <ToolIcon d="M12 5v14M5 12h14" />
              </button>
              <button
                type="button"
                aria-label="缩小"
                title="缩小"
                onClick={() => apiRef.current?.dolly(1.25)}
              >
                <ToolIcon d="M5 12h14" />
              </button>
              <button
                type="button"
                aria-label="复位视角"
                title="复位视角"
                onClick={() => apiRef.current?.reset()}
              >
                <ToolIcon d="M4 11a8 8 0 1 1 2.34 5.66M4 5v6h6" />
              </button>
              <button
                type="button"
                aria-pressed={pulseEnabled}
                aria-label={pulseEnabled ? "暂停跳动" : "恢复跳动"}
                title={pulseEnabled ? "暂停跳动" : "恢复跳动"}
                onClick={() => setPulseEnabled((enabled) => !enabled)}
              >
                <ToolIcon d={pulseEnabled ? "M9 5v14M15 5v14" : "M8 5l11 7-11 7z"} />
              </button>
              <button
                type="button"
                aria-pressed={xrayOverview}
                aria-label={xrayOverview ? "关闭心腔透视" : "透视内部心腔"}
                title={xrayOverview ? "关闭心腔透视" : "透视内部心腔（看左右心室）"}
                onClick={() => setXrayOverview((on) => !on)}
              >
                <ToolIcon d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
              </button>
              {onToggleTheme && (
                <button
                  type="button"
                  aria-pressed={colorTheme === "medical"}
                  aria-label={colorTheme === "medical" ? "切换为教学分区色" : "切换为医学写实色"}
                  title={
                    colorTheme === "medical"
                      ? "当前：医学写实色（点击切分区色）"
                      : "当前：教学分区色（点击切写实色）"
                  }
                  onClick={onToggleTheme}
                >
                  <ToolIcon d="M12 3a9 9 0 1 0 9 9c0-1.5-1.2-2.5-2.6-2.5h-1.8a2 2 0 0 1-2-2V6a3 3 0 0 0-2.6-3z" />
                </button>
              )}
              <button
                type="button"
                aria-pressed={spotEnabled}
                aria-label={spotEnabled ? "关闭舞台聚光灯" : "打开舞台聚光灯"}
                title={spotEnabled ? "关闭舞台聚光灯" : "打开舞台聚光灯"}
                onClick={() => setSpotlightEnabled((enabled) => !enabled)}
              >
                <ToolIcon d="M12 3 6 20h12L12 3zM12 3v3" />
              </button>
            </div>
          )}
        </>
      )}

      {degraded && hero && (
        <figure className="heart-fallback">
          <div className="heart-fallback-stack">
            <img
              src={`/${hero.views.coronal.base}`}
              alt={`${hero.name}的冠状位示意切面，代替整体 3D 视图`}
              width={288}
              height={288}
            />
            <img
              src={`/${hero.views.coronal.overlay}`}
              alt=""
              aria-hidden="true"
              width={288}
              height={288}
            />
          </div>
          <figcaption>
            3D 暂时无法显示，先用体积最大的结构「{hero.name}
            」的冠状位切面代替；三视图与信息卡不受影响。
          </figcaption>
        </figure>
      )}
    </section>
  );
}

function makeDust(apex: THREE.Vector3, target: THREE.Vector3, angle: number): THREE.Points {
  const count = 54;
  const dir = new THREE.Vector3().subVectors(target, apex);
  const length = Math.max(dir.length(), 1e-3);
  dir.normalize();
  const side = new THREE.Vector3(0, 0, 1).cross(dir).normalize();
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  const up = new THREE.Vector3().crossVectors(dir, side).normalize();
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const t = 0.15 + Math.random() * 0.85;
    const radius = Math.tan(angle) * length * t * Math.sqrt(Math.random()) * 0.8;
    const phi = Math.random() * Math.PI * 2;
    const point = apex
      .clone()
      .addScaledVector(dir, t * length)
      .addScaledVector(side, Math.cos(phi) * radius)
      .addScaledVector(up, Math.sin(phi) * radius);
    positions.set([point.x, point.y, point.z], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: 0xffe3bd,
      map: softDot(),
      size: 0.026,
      transparent: true,
      opacity: 0.55,
      alphaTest: 0.02,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  );
}

function softDot(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.4, "rgba(255,255,255,0.45)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 32, 32);
  }
  return new THREE.CanvasTexture(canvas);
}

function ToolIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function dispose(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child.type !== "Mesh" && child.type !== "Points") return;
    const mesh = child as THREE.Mesh;
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const phys = material as THREE.MeshPhysicalMaterial;
      phys.alphaMap?.dispose();
      phys.map?.dispose();
      phys.bumpMap?.dispose();
      phys.roughnessMap?.dispose();
      material.dispose();
    }
  });
}
