/**
 * 医学写实色 / 教学分区色双模式与高精度平滑 BP3D 网格绑定。
 * 保持与 structures.json 的 1–9 冻结结构 ID 一一对应，不破坏三视图与 CT 的目录校验。
 */

export type ColorTheme = "medical" | "teaching";

/** 温润医学图谱写实配色：动脉/左心温润绯红、静脉/右心沉稳蓝靛、心肌鲜活暗肌红。 */
export const MEDICAL_PALETTE: Readonly<Record<string, string>> = {
  myo: "#b8565f",
  la: "#cc6b79",
  lv: "#d94352",
  ra: "#6c7eb8",
  rv: "#5272b8",
  aorta: "#e0534c",
  pa: "#5e82c4",
  pv: "#e0757c",
  lxa: "#d67d8b",
};

export const REFERENCE_PART_COLORS: Readonly<
  Record<
    ColorTheme,
    {
      coronaryArteries: string;
      coronarySinus: string;
      venaCava: string;
    }
  >
> = {
  medical: {
    coronaryArteries: "#e64848",
    coronarySinus: "#4e6ca8",
    venaCava: "#6377b0",
  },
  teaching: {
    coronaryArteries: "#c94a4e",
    coronarySinus: "#5c73a8",
    venaCava: "#4f8f86",
  },
};

export function resolveStructureColor(
  structure: { id: string; color: string },
  theme: ColorTheme,
): string {
  if (theme === "medical") {
    return MEDICAL_PALETTE[structure.id] ?? structure.color;
  }
  return structure.color;
}

/**
 * 首页 1–9 号结构对应的高精度平滑 BP3D 网格路径（位于 public/assets/circulation/）。
 * `lxa`（左心耳）由标注体素 marching cubes 生成后与其它部件共用 BP3D 世界变换与 Taubin 抛光。
 */
export const SMOOTH_HEART_BINDINGS: Readonly<Record<string, readonly string[]>> = {
  myo: ["assets/circulation/ventricle-wall.glb"],
  la: ["assets/circulation/atrium-wall-left.glb"],
  lv: ["assets/circulation/lv.glb", "assets/circulation/papillary-left.glb"],
  ra: ["assets/circulation/atrium-wall-right.glb"],
  rv: ["assets/circulation/rv.glb", "assets/circulation/papillary-right.glb"],
  aorta: ["assets/circulation/aorta.glb"],
  pa: ["assets/circulation/pulmonary-trunk.glb"],
  pv: [
    "assets/circulation/pv-left-superior.glb",
    "assets/circulation/pv-right-superior.glb",
    "assets/circulation/pv-left-inferior.glb",
    "assets/circulation/pv-right-inferior.glb",
  ],
  lxa: ["assets/circulation/lxa.glb"],
};

export interface ReferenceHeartPart {
  id: string;
  file: string;
  ownerStructureId: string;
  kind: "vessel" | "coronary";
}

/** 补充心外膜冠状血管网与上/下腔静脉残端，使心脏外观具备完整解剖标志。 */
export const REFERENCE_HEART_PARTS: readonly ReferenceHeartPart[] = [
  {
    id: "svc",
    file: "assets/circulation/svc.glb",
    ownerStructureId: "ra",
    kind: "vessel",
  },
  {
    id: "ivc",
    file: "assets/circulation/ivc.glb",
    ownerStructureId: "ra",
    kind: "vessel",
  },
  {
    id: "coronary-arteries",
    file: "assets/circulation/coronary-arteries.glb",
    ownerStructureId: "myo",
    kind: "coronary",
  },
  {
    id: "coronary-sinus",
    file: "assets/circulation/coronary-sinus.glb",
    ownerStructureId: "myo",
    kind: "coronary",
  },
];

/** 大血管空心管口断端（manifest.stumps）归属的主目录结构 ID。 */
export const STUMP_OWNER_MAP: Readonly<Record<string, string>> = {
  aorta: "aorta",
  "pulmonary-trunk": "pa",
  svc: "ra",
  ivc: "ra",
};
