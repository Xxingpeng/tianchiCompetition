"""双肺包络与气管资产的验收线：不依赖 assets_raw 原始归档，全部走合成数据。"""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import numpy as np
import pytest

from .. import lungs
from ..geom import Mesh

CUBE_VERTICES = np.array(
    [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
    ],
    dtype=float,
)
CUBE_FACES = np.array(
    [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [2, 3, 7],
        [2, 7, 6],
        [1, 2, 6],
        [1, 6, 5],
        [0, 4, 7],
        [0, 7, 3],
    ],
    dtype=np.int32,
)


def cube_mesh(scale: float = 1.0) -> Mesh:
    return Mesh(CUBE_VERTICES * scale, CUBE_FACES.copy())


def ellipsoid_points(count: int = 4000, axes: tuple[float, float, float] = (36.0, 45.0, 40.0)):
    """椭球内均匀采样的点云，模拟肺内部件顶点把包络填实。"""
    rng = np.random.default_rng(7)
    direction = rng.normal(size=(count, 3))
    direction /= np.linalg.norm(direction, axis=1, keepdims=True)
    radius = np.cbrt(rng.random(count))
    return direction * radius[:, None] * np.asarray(axes)


def test_fids_for_reads_committed_table():
    ids = lungs._fids_for("FMA7309")
    assert len(ids) == 156
    assert ids == sorted(ids)
    assert all(fid.startswith("FJ") for fid in ids)
    assert len(lungs._fids_for("FMA7310")) == 124


def test_fids_for_unknown_fma_raises():
    with pytest.raises(ValueError, match="没有构成件"):
        lungs._fids_for("FMA0000")


def test_merge_offsets_faces():
    merged = lungs._merge([cube_mesh(1.0), cube_mesh(2.0)])
    assert len(merged.vertices) == 16
    assert merged.faces.max() == 15
    assert merged.faces.min() == 0
    np.testing.assert_allclose(merged.vertices[8:], CUBE_VERTICES * 2.0)


def test_alpha_boundary_returns_enclosing_triangles():
    boundary = lungs._alpha_boundary(ellipsoid_points(600, (20.0, 20.0, 20.0)), 55.0)
    assert boundary.ndim == 2 and boundary.shape[1] == 3
    assert len(boundary) > 100
    rounded = np.unique(boundary, axis=0)
    assert len(rounded) == len(boundary)


def test_alpha_boundary_too_small_raises():
    corners = np.array(
        [[x, y, z] for x in (0.0, 200.0) for y in (0.0, 200.0) for z in (0.0, 200.0)]
    )
    with pytest.raises(ValueError, match="alpha 过小"):
        lungs._alpha_boundary(corners, 10.0)


def test_ensure_obj_extracts_from_zip(tmp_path, monkeypatch):
    zip_path = tmp_path / "partof.zip"
    obj_dir = tmp_path / "objs"
    obj_dir.mkdir()
    with zipfile.ZipFile(zip_path, "w") as archive:
        archive.writestr("partof_BP3D_4.0_obj_99/FJ9999.obj", "v 0 0 0\n")
    monkeypatch.setattr(lungs, "ZIP_PATH", zip_path)
    monkeypatch.setattr(lungs, "OBJ_DIR", obj_dir)
    extracted = lungs._ensure_obj("FJ9999")
    assert extracted.read_text(encoding="utf-8") == "v 0 0 0\n"
    # 第二次直接读缓存，不再碰压缩包
    zip_path.unlink()
    assert lungs._ensure_obj("FJ9999") == extracted


def test_ensure_obj_without_sources_raises(tmp_path, monkeypatch):
    monkeypatch.setattr(lungs, "ZIP_PATH", tmp_path / "missing.zip")
    monkeypatch.setattr(lungs, "OBJ_DIR", tmp_path)
    with pytest.raises(FileNotFoundError, match="PART-OF"):
        lungs._ensure_obj("FJ1111")


def _patch_synthetic_sources(monkeypatch, points: np.ndarray) -> None:
    monkeypatch.setattr(lungs, "_ensure_obj", lambda fid: Path(fid))
    monkeypatch.setattr(
        lungs,
        "load_obj",
        lambda path: Mesh(points.copy(), np.empty((0, 3), dtype=np.int32)),
    )


def test_build_lung_clips_medial_plane(monkeypatch):
    _patch_synthetic_sources(monkeypatch, ellipsoid_points())
    right = lungs.build_lung("lung-right")
    lo, hi = right.bounds
    assert len(right.faces) > 0
    assert hi[0] <= 0.0 + lungs.LUNG_SPACING
    assert lo[0] < -20.0
    left = lungs.build_lung("lung-left")
    lo, hi = left.bounds
    assert lo[0] >= 18.0 - lungs.LUNG_SPACING
    assert hi[0] > 25.0


def test_build_airway_merges_three_segments(monkeypatch):
    monkeypatch.setattr(lungs, "_ensure_obj", lambda fid: Path(fid))
    calls: list[str] = []

    def fake_load(path: Path) -> Mesh:
        calls.append(str(path))
        shift = 3.0 * len(calls)
        return Mesh(CUBE_VERTICES + np.array([shift, 0.0, 0.0]), CUBE_FACES.copy())

    monkeypatch.setattr(lungs, "load_obj", fake_load)
    airway = lungs.build_airway()
    assert len(calls) == len(lungs.AIRWAY_FIDS)
    lo, hi = airway.bounds
    assert hi[0] - lo[0] > 6.0
    assert len(airway.faces) > 0


def test_part_entry_rounds_bounds():
    entry = lungs._part_entry("airway", "airway", "#d8aaa4", cube_mesh(), b"x" * 12)
    assert entry["file"] == "circulation/airway.glb"
    assert entry["bounds"] == [[-1.0, -1.0, -1.0], [1.0, 1.0, 1.0]]
    assert entry["vertices"] == 8 and entry["faces"] == 12
    assert entry["bytes"] == 12


def test_update_manifest_replaces_idempotently(tmp_path, monkeypatch):
    out_dir = tmp_path
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(
            {
                "parts": [
                    {
                        "id": "aorta",
                        "file": "circulation/aorta.glb",
                        "group": "artery",
                        "color": "#c00",
                        "bounds": [[-2.0, -2.0, -2.0], [2.0, 2.0, 2.0]],
                    }
                ],
                "bounds": [[-2.0, -2.0, -2.0], [2.0, 2.0, 2.0]],
                "note": "几何来源：BodyParts3D（CC BY 4.0）。",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (out_dir / "aorta.glb").write_bytes(b"0" * 10)
    (out_dir / "lung-right.glb").write_bytes(b"0" * 5)
    monkeypatch.setattr(lungs, "OUT_DIR", out_dir)
    monkeypatch.setattr(lungs, "MANIFEST", manifest_path)

    entry = lungs._part_entry("lung-right", "lung", "#b9737b", cube_mesh(3.0), b"0" * 5)
    lungs.update_manifest([entry])
    lungs.update_manifest([entry])

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    ids = [part["id"] for part in manifest["parts"]]
    assert ids.count("lung-right") == 1
    assert set(ids) == {"aorta", "lung-right"}
    assert manifest["bounds"] == [[-3.0, -3.0, -3.0], [3.0, 3.0, 3.0]]
    assert manifest["totalBytes"] == 15
    assert manifest["note"].count(lungs.NOTE_SUFFIX) == 1


def test_main_writes_assets_and_enforces_budgets(tmp_path, monkeypatch):
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps({"parts": [], "bounds": [[0, 0, 0], [1, 1, 1]], "note": "来源："}),
        encoding="utf-8",
    )
    monkeypatch.setattr(lungs, "OUT_DIR", tmp_path)
    monkeypatch.setattr(lungs, "MANIFEST", manifest_path)
    monkeypatch.setattr(lungs, "build_lung", lambda part_id: cube_mesh())
    monkeypatch.setattr(lungs, "build_airway", lambda: cube_mesh())

    lungs.main()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert {part["id"] for part in manifest["parts"]} == {"lung-right", "lung-left", "airway"}
    assert (tmp_path / "airway.glb").stat().st_size > 0

    monkeypatch.setattr(lungs, "MAX_FILE_BYTES", 1)
    with pytest.raises(ValueError, match="超过单文件预算"):
        lungs.main()

    monkeypatch.setattr(lungs, "MAX_FILE_BYTES", 2_000_000)
    monkeypatch.setattr(lungs, "MAX_TOTAL_BYTES", 1)
    with pytest.raises(ValueError, match="超过总预算"):
        lungs.main()


def test_main_requires_existing_manifest(tmp_path, monkeypatch):
    monkeypatch.setattr(lungs, "OUT_DIR", tmp_path)
    monkeypatch.setattr(lungs, "MANIFEST", tmp_path / "manifest.json")
    with pytest.raises(FileNotFoundError, match="cinematic"):
        lungs.main()
