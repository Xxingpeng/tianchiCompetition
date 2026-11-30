"""BodyParts3D PART-OF 双肺与气管/主支气管资产。

BP3D 的两条官方归档都没有「肺实质表面」：isa 包不含呼吸系统，partof 包里的
right/left lung 只由肺段内的支气管、动静脉等 156/124 个构件组成。因此这里不伪造
一个「官方肺表面」，而是：

1. 气管与左右主支气管（FJ2541/FJ2539/FJ2450）直接焊接、抛光，保留原始几何；
2. 双肺用同一批官方肺内构件顶点做 alpha-shape 包络（45–55 mm），把肺段树
   的解剖占位收成一对实体肺轮廓，再体素化、形态学开运算去掉肺门突起、
   切除内侧平面，最后 marching cubes + Taubin 磨圆。

产物与心脏共用一套世界毫米坐标，前端仍按心室外壳统一归一化；manifest 里
source 继续署名 BodyParts3D（CC BY 4.0），note 说明肺为包络重建。
"""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import Delaunay

from .geom import Mesh, dedupe_vertices, load_obj
from .glb import write_glb
from .smooth import taubin_smooth, unify_winding
from .surface import mesh_from_mask
from .voxel import voxelize_mesh

ROOT = Path(__file__).resolve().parents[2]
ZIP_PATH = ROOT / "assets_raw" / "partof_BP3D_4.0_obj_99.zip"
OBJ_DIR = ROOT / "assets_raw" / "bodyparts3d_partof"
PART_TABLE = Path(__file__).resolve().parent / "data" / "partof_lung_parts.txt"
OUT_DIR = ROOT / "public" / "assets" / "circulation"
MANIFEST = OUT_DIR / "manifest.json"
ZIP_PREFIX = "partof_BP3D_4.0_obj_99/"

LUNG_SPECS: dict[str, dict[str, object]] = {
    # clip_x：内侧（肺门）切除平面；右肺内侧在 +x，左肺在 -x
    "lung-right": {"fma": "FMA7309", "clip_sign": 1, "clip_x": 0.0, "color": "#b9737b"},
    "lung-left": {"fma": "FMA7310", "clip_sign": -1, "clip_x": 18.0, "color": "#b9737b"},
}
AIRWAY_FIDS = ("FJ2541", "FJ2539", "FJ2450")
AIRWAY_COLOR = "#d8aaa4"
ALPHA_MM = 55.0
LUNG_SPACING = 2.4
OPENING_ITERATIONS = 2
MAX_FILE_BYTES = 2_000_000
MAX_TOTAL_BYTES = 8_000_000
NOTE_SUFFIX = "双肺为 BodyParts3D 肺内构件点云的包络重建；气管与主支气管为原始网格。"


def _fids_for(fma: str) -> list[str]:
    rows = PART_TABLE.read_text(encoding="utf-8").splitlines()
    ids = {
        parts[2]
        for parts in (row.split("\t") for row in rows)
        if len(parts) >= 3 and parts[0] == fma
    }
    if not ids:
        raise ValueError(f"{fma} 在 {PART_TABLE.name} 里没有构成件")
    return sorted(ids)


def _ensure_obj(fid: str) -> Path:
    path = OBJ_DIR / f"{fid}.obj"
    if not path.exists():
        if not ZIP_PATH.exists():
            raise FileNotFoundError(f"缺少 {ZIP_PATH}，请先下载 BodyParts3D PART-OF 归档")
        with zipfile.ZipFile(ZIP_PATH) as archive:
            path.write_bytes(archive.read(f"{ZIP_PREFIX}{fid}.obj"))
    return path


def _merge(meshes: list[Mesh]) -> Mesh:
    vertices: list[np.ndarray] = []
    faces: list[np.ndarray] = []
    offset = 0
    for mesh in meshes:
        vertices.append(mesh.vertices)
        faces.append(mesh.faces.astype(np.int64) + offset)
        offset += len(mesh.vertices)
    return Mesh(np.vstack(vertices), np.vstack(faces).astype(np.int32))


def _alpha_boundary(points: np.ndarray, alpha_mm: float) -> np.ndarray:
    """保留最长边小于 alpha 的 Delaunay 四面体，取其边界面。"""
    tri = Delaunay(points, qhull_options="QJ")
    tets = tri.simplices
    tets = tets[(tets >= 0).all(axis=1)]
    corners = tri.points[tets]
    edges = np.stack(
        [
            np.linalg.norm(corners[:, i] - corners[:, j], axis=1)
            for i, j in ((0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3))
        ],
        axis=1,
    )
    tets = tets[edges.max(axis=1) < alpha_mm]
    if len(tets) == 0:
        raise ValueError("alpha 过小，没有保留任何四面体")
    faces = np.vstack(
        [tets[:, [0, 1, 2]], tets[:, [0, 1, 3]], tets[:, [0, 2, 3]], tets[:, [1, 2, 3]]]
    )
    faces.sort(axis=1)
    unique, counts = np.unique(faces, axis=0, return_counts=True)
    return unique[counts == 1]


def build_lung(part_id: str) -> Mesh:
    spec = LUNG_SPECS[part_id]
    points = np.vstack([load_obj(_ensure_obj(fid)).vertices for fid in _fids_for(str(spec["fma"]))])
    sample = np.unique(np.round(points, 2), axis=0)[::3]
    boundary = _alpha_boundary(sample, ALPHA_MM)

    lo = sample.min(axis=0) - 8.0
    shape = tuple(np.ceil((sample.max(axis=0) + 8.0 - lo) / LUNG_SPACING).astype(int))
    mask = voxelize_mesh(Mesh(sample, boundary), shape, LUNG_SPACING, lo, cast_axis=0)
    xs = lo[0] + (np.arange(shape[0]) + 0.5) * LUNG_SPACING
    if int(spec["clip_sign"]) > 0:
        mask &= (xs < float(spec["clip_x"]))[:, None, None]
    else:
        mask &= (xs > float(spec["clip_x"]))[:, None, None]
    mask = ndi.binary_opening(
        mask, ndi.generate_binary_structure(3, 1), iterations=OPENING_ITERATIONS
    )
    labels, count = ndi.label(mask)
    if count > 1:
        sizes = ndi.sum(mask, labels, range(1, count + 1))
        mask = labels == 1 + int(np.argmax(sizes))
    if int(mask.sum()) < 1000:
        raise ValueError(f"{part_id} 体素不足，肺包络失败")
    mesh = mesh_from_mask(mask, LUNG_SPACING, lo)
    polished, _ = taubin_smooth(
        dedupe_vertices(mesh),
        spacing=LUNG_SPACING,
        iterations=22,
        max_displacement_voxels=1.0,
        check_volume=False,
        clamp_displacement=True,
    )
    return polished


def build_airway() -> Mesh:
    merged = _merge([load_obj(_ensure_obj(fid)) for fid in AIRWAY_FIDS])
    welded = unify_winding(dedupe_vertices(merged))
    polished, _ = taubin_smooth(
        welded,
        spacing=1.0,
        iterations=8,
        max_displacement_voxels=1.2,
        keep_boundary=False,
        check_volume=False,
        clamp_displacement=True,
    )
    return polished


def _round(value: np.ndarray) -> list[float]:
    return [round(float(item), 2) for item in value]


def _part_entry(part_id: str, group: str, color: str, mesh: Mesh, data: bytes) -> dict[str, object]:
    lo, hi = mesh.bounds
    return {
        "id": part_id,
        "file": f"circulation/{part_id}.glb",
        "group": group,
        "color": color,
        "bounds": [_round(lo), _round(hi)],
        "vertices": len(mesh.vertices),
        "faces": len(mesh.faces),
        "bytes": len(data),
    }


def update_manifest(entries: list[dict[str, object]]) -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    fresh_ids = {str(entry["id"]) for entry in entries}
    parts = [part for part in manifest["parts"] if part["id"] not in fresh_ids]
    parts.extend(entries)
    manifest["parts"] = parts
    lo = np.min([part["bounds"][0] for part in parts], axis=0)
    hi = np.max([part["bounds"][1] for part in parts], axis=0)
    manifest["bounds"] = [_round(lo), _round(hi)]
    total = 0
    for part in parts:
        path = OUT_DIR / Path(str(part["file"])).name
        part.setdefault("bytes", path.stat().st_size)
        total += int(part["bytes"])
    manifest["totalBytes"] = total
    note = str(manifest["note"])
    if NOTE_SUFFIX not in note:
        manifest["note"] = f"{note}{NOTE_SUFFIX}"
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if not MANIFEST.exists():
        raise FileNotFoundError(f"缺少 {MANIFEST}，请先运行 cinematic 管线")
    entries: list[dict[str, object]] = []
    for part_id, spec in LUNG_SPECS.items():
        mesh = build_lung(part_id)
        data = write_glb(mesh, str(spec["color"]))
        if len(data) > MAX_FILE_BYTES:
            raise ValueError(f"{part_id}.glb 超过单文件预算：{len(data)} B")
        (OUT_DIR / f"{part_id}.glb").write_bytes(data)
        entries.append(_part_entry(part_id, "lung", str(spec["color"]), mesh, data))
        print(
            f"{part_id:12s} {len(mesh.vertices):6d} 顶点 {len(mesh.faces):6d} 面 {len(data):9d} B"
        )

    airway = build_airway()
    data = write_glb(airway, AIRWAY_COLOR)
    (OUT_DIR / "airway.glb").write_bytes(data)
    entries.append(_part_entry("airway", "airway", AIRWAY_COLOR, airway, data))
    print(
        f"{'airway':12s} {len(airway.vertices):6d} 顶点 {len(airway.faces):6d} 面 {len(data):9d} B"
    )

    update_manifest(entries)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if int(manifest["totalBytes"]) > MAX_TOTAL_BYTES:
        raise ValueError(f"循环演示资产超过总预算：{manifest['totalBytes']} B")
    print(f"manifest 更新完成，共 {len(manifest['parts'])} 件、{manifest['totalBytes']} B")


if __name__ == "__main__":
    main()
