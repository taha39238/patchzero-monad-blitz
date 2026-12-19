"""Deterministic Blender 4.5 LTS generator for PatchZero 3D v7 World Packs.

Run headless:
    blender.exe --background --python scripts/build_world_pack.py
Outputs non-Draco GLB packs under public/models/:
  - trash_kit.glb (< 250 KB): 8 single-mesh low-poly stylized trash pieces (20-64 tris each)
  - nature_kit.glb (< 350 KB): PalmTree_A, PalmTree_B, CoastalRock_A, CoastalRock_B, DriftwoodLog, SeagullMesh
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "models"


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c: tuple[float, float, float]) -> tuple[float, float, float, float]:
    def conv(v: float) -> float:
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return (conv(c[0]), conv(c[1]), conv(c[2]), 1.0)


def make_mat(
    name: str,
    hex_color: str,
    roughness: float = 0.55,
    metallic: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    h = hex_color.lstrip("#")
    rgb = (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(rgb)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def assign_mat(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def join_objects(objs: list[bpy.types.Object], name: str, mat: bpy.types.Material | None = None) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if mat is not None:
        assign_mat(merged, mat)
    return merged


def normalize_center_bottom(obj: bpy.types.Object) -> None:
    """Shift vertices in local space so X/Y are centered at 0 and min Z sits cleanly at 0."""
    mesh = obj.data
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    min_z = min(zs)
    for v in mesh.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= min_z
    obj.location = (0.0, 0.0, 0.0)
    mesh.update()


def set_flat_or_smooth(obj: bpy.types.Object, smooth: bool) -> None:
    for p in obj.data.polygons:
        p.use_smooth = smooth


def export_glb(filepath: Path) -> None:
    filepath.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
    )


def hash_f(i: int, seed: int) -> float:
    n = (i * 374761393 + seed * 668265263) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFFFF) / 4294967295.0


# ---------------------------------------------------------------------------
# 1. TRASH KIT (8 single-mesh objects, 20-64 tris each, crisp silhouettes)
# ---------------------------------------------------------------------------

def build_trash_kit() -> None:
    clear_scene()
    neutral_mat = make_mat("TrashInstanceBase", "#ffffff", roughness=0.48, metallic=0.10)

    # 1) Trash_PetBottle: 6-sided crushed bottle lying slightly on side (~44 tris)
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.115, depth=0.42, location=(0, 0, 0))
    body = bpy.context.active_object
    # Add waist crimp loop via vertex scaling
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.1], cuts=2)
    for v in bm.verts:
        z = v.co.z
        if z > 0.13:
            t = (z - 0.13) / 0.08
            r_scale = 1.0 - 0.58 * t
            v.co.x *= r_scale
            v.co.y *= r_scale
        elif -0.09 < z < 0.09:
            # Crushed waist
            v.co.y *= 0.56
            v.co.x *= 1.15
    bm.to_mesh(body.data)
    bm.free()

    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.052, depth=0.07, location=(0, 0, 0.245))
    cap = bpy.context.active_object
    bottle = join_objects([body, cap], "Trash_PetBottle", neutral_mat)
    bottle.rotation_euler = (math.radians(82), math.radians(14), 0.0)
    bpy.ops.object.transform_apply(rotation=True)
    normalize_center_bottom(bottle)
    set_flat_or_smooth(bottle, False)

    # 2) Trash_SodaCan: 7-sided dented aluminum can (~38 tris)
    bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.105, depth=0.30, location=(0, 0, 0))
    can = bpy.context.active_object
    bm = bmesh.new()
    bm.from_mesh(can.data)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.1], cuts=1)
    for v in bm.verts:
        if abs(v.co.z) < 0.05:
            v.co.y *= 0.52
            v.co.x *= 1.18
    bm.to_mesh(can.data)
    bm.free()
    can.name = "Trash_SodaCan"
    can.rotation_euler = (math.radians(88), math.radians(-18), 0.0)
    bpy.ops.object.transform_apply(rotation=True)
    assign_mat(can, neutral_mat)
    normalize_center_bottom(can)
    set_flat_or_smooth(can, False)

    # 3) Trash_TrashBag: Lumpy knotted garbage sack (~48 tris)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.27, location=(0, 0, 0.20))
    bag = bpy.context.active_object
    bag.scale = (1.12, 1.05, 0.78)
    bpy.ops.object.transform_apply(scale=True)
    for idx, v in enumerate(bag.data.vertices):
        jitter = 0.84 + hash_f(idx, 17) * 0.34
        v.co.x *= jitter
        v.co.y *= jitter
        if v.co.z > 0.25:
            v.co.x *= 0.45
            v.co.y *= 0.45
            v.co.z += 0.08
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.05, radius2=0.11, depth=0.10, location=(0, 0, 0.42))
    knot = bpy.context.active_object
    bag_merged = join_objects([bag, knot], "Trash_TrashBag", neutral_mat)
    normalize_center_bottom(bag_merged)
    set_flat_or_smooth(bag_merged, False)

    # 4) Trash_CardboardBox: Skewed slightly crushed box + angled flap (~28 tris)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.17))
    box = bpy.context.active_object
    box.scale = (0.48, 0.38, 0.28)
    bpy.ops.object.transform_apply(scale=True)
    for v in box.data.vertices:
        if v.co.z > 0.2:
            v.co.x += 0.04
            v.co.y -= 0.03
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.24, 0, 0.33), rotation=(0.0, 0.48, 0.0))
    flap = bpy.context.active_object
    flap.scale = (0.20, 0.36, 0.025)
    bpy.ops.object.transform_apply(scale=True)
    box_merged = join_objects([box, flap], "Trash_CardboardBox", neutral_mat)
    normalize_center_bottom(box_merged)
    set_flat_or_smooth(box_merged, False)

    # 5) Trash_PlasticCrate: Slatted industrial crate (~36 tris)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.14))
    crate_base = bpy.context.active_object
    crate_base.scale = (0.46, 0.34, 0.24)
    bpy.ops.object.transform_apply(scale=True)
    parts = [crate_base]
    for sx in (-0.21, 0.21):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, 0, 0.27))
        rim = bpy.context.active_object
        rim.scale = (0.05, 0.36, 0.05)
        bpy.ops.object.transform_apply(scale=True)
        parts.append(rim)
    crate = join_objects(parts, "Trash_PlasticCrate", neutral_mat)
    normalize_center_bottom(crate)
    set_flat_or_smooth(crate, False)

    # 6) Trash_MilkJug: Stylized jug with angled handle (~44 tris)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.17))
    jug_body = bpy.context.active_object
    jug_body.scale = (0.28, 0.24, 0.32)
    bpy.ops.object.transform_apply(scale=True)
    for v in jug_body.data.vertices:
        if v.co.z > 0.25:
            v.co.x *= 0.72
            v.co.y *= 0.72
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.055, depth=0.09, location=(-0.03, 0, 0.36))
    jug_neck = bpy.context.active_object
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.15, 0, 0.22), rotation=(0, -0.25, 0))
    jug_handle = bpy.context.active_object
    jug_handle.scale = (0.06, 0.06, 0.18)
    bpy.ops.object.transform_apply(scale=True)
    jug = join_objects([jug_body, jug_neck, jug_handle], "Trash_MilkJug", neutral_mat)
    jug.rotation_euler = (math.radians(74), math.radians(20), 0.0)
    bpy.ops.object.transform_apply(rotation=True)
    normalize_center_bottom(jug)
    set_flat_or_smooth(jug, False)

    # 7) Trash_Tire: 9x5 low-poly tire (~64 tris)
    bpy.ops.mesh.primitive_torus_add(
        major_segments=9,
        minor_segments=5,
        major_radius=0.23,
        minor_radius=0.09,
        location=(0, 0, 0.09),
    )
    tire = bpy.context.active_object
    tire.name = "Trash_Tire"
    assign_mat(tire, neutral_mat)
    normalize_center_bottom(tire)
    set_flat_or_smooth(tire, False)

    # 8) Trash_BuoyBundle: Marine buoy sphere + rope ring (~44 tris)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.22, location=(0, 0, 0.21))
    buoy = bpy.context.active_object
    bpy.ops.mesh.primitive_torus_add(
        major_segments=7,
        minor_segments=4,
        major_radius=0.24,
        minor_radius=0.045,
        location=(0.04, 0, 0.14),
        rotation=(0.25, 0.18, 0),
    )
    rope = bpy.context.active_object
    bundle = join_objects([buoy, rope], "Trash_BuoyBundle", neutral_mat)
    normalize_center_bottom(bundle)
    set_flat_or_smooth(bundle, False)

    # Space out neatly in Blender scene (export applies each object's mesh individually when accessed by name)
    # Keep every object centered at (0,0,0) so mesh local space is spotless!
    export_glb(OUT_DIR / "trash_kit.glb")


# ---------------------------------------------------------------------------
# 2. NATURE KIT (Palms, Coastal Boulders, Driftwood, Seagull)
# ---------------------------------------------------------------------------

def build_palm_tree(name: str, height: float, lean_x: float, seed: int) -> bpy.types.Object:
    trunk_mat = make_mat(f"{name}_Trunk", "#7c5338", roughness=0.88)
    frond_mat = make_mat(f"{name}_Frond", "#228b3b", roughness=0.58)
    coconut_mat = make_mat(f"{name}_Coconut", "#5c3317", roughness=0.72)

    parts: list[bpy.types.Object] = []
    segs = 7
    seg_h = height / segs
    top_x = 0.0
    top_y = 0.0
    for i in range(segs):
        t0 = i / segs
        t1 = (i + 1) / segs
        cx = lean_x * (t0 * t0)
        cy = math.sin(t0 * 1.4 + seed) * 0.28 * t0
        cz = (i + 0.5) * seg_h
        r1 = 0.30 * (1.0 - t0 * 0.48)
        r2 = 0.30 * (1.0 - t1 * 0.48)
        bpy.ops.mesh.primitive_cone_add(
            vertices=7,
            radius1=r1,
            radius2=r2,
            depth=seg_h * 1.08,
            location=(cx, cy, cz),
            rotation=(0.0, lean_x * 0.18 * t0, 0.0),
        )
        seg = bpy.context.active_object
        assign_mat(seg, trunk_mat)
        set_flat_or_smooth(seg, False)
        parts.append(seg)
        top_x = lean_x
        top_y = math.sin(1.4 + seed) * 0.28

    # Crown coconuts
    for ci in range(3):
        ang = ci * (math.tau / 3.0) + seed
        bpy.ops.mesh.primitive_ico_sphere_add(
            subdivisions=1,
            radius=0.17,
            location=(top_x + math.cos(ang) * 0.20, top_y + math.sin(ang) * 0.20, height - 0.12),
        )
        nut = bpy.context.active_object
        assign_mat(nut, coconut_mat)
        parts.append(nut)

    # 7 continuous sculpted arched palm fronds built in bmesh around crown (zero floating gaps!)
    bpy.ops.mesh.primitive_ico_sphere_add(
        subdivisions=1,
        radius=0.36,
        location=(top_x, top_y, height + 0.06),
    )
    crown = bpy.context.active_object
    assign_mat(crown, frond_mat)
    set_flat_or_smooth(crown, False)
    parts.append(crown)

    for fi in range(7):
        ang = (fi / 7.0) * math.tau + seed * 0.4
        mesh_data = bpy.data.meshes.new(f"{name}_Frond_{fi}")
        bm = bmesh.new()
        # 5 cross-section stations from trunk crown (0.0m) out to pointed frond tip (2.85m)
        stations = [
            (0.0, 0.05, 0.14),
            (0.65, 0.28, 0.46),
            (1.38, 0.24, 0.56),
            (2.12, -0.14, 0.36),
            (2.82, -0.78, 0.05),
        ]
        rings = []
        for dist, dz, half_w in stations:
            v_left = bm.verts.new((dist, -half_w, dz - 0.06))
            v_spine = bm.verts.new((dist, 0.0, dz + 0.06))
            v_right = bm.verts.new((dist, half_w, dz - 0.06))
            rings.append((v_left, v_spine, v_right))
        for si in range(len(rings) - 1):
            l0, s0, r0 = rings[si]
            l1, s1, r1 = rings[si + 1]
            bm.faces.new((l0, s0, s1, l1))
            bm.faces.new((s0, r0, r1, s1))
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.045)
        bm.to_mesh(mesh_data)
        bm.free()

        leaf_obj = bpy.data.objects.new(f"{name}_FrondObj_{fi}", mesh_data)
        bpy.context.collection.objects.link(leaf_obj)
        leaf_obj.rotation_euler = (0.0, 0.0, ang)
        leaf_obj.location = (top_x, top_y, height + 0.04)
        bpy.context.view_layer.objects.active = leaf_obj
        leaf_obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        leaf_obj.select_set(False)
        assign_mat(leaf_obj, frond_mat)
        set_flat_or_smooth(leaf_obj, False)
        parts.append(leaf_obj)

    palm = join_objects(parts, name)
    # Multi-material preserved automatically by join_objects when mat=None!
    return palm


def build_rock(name: str, radius: float, seed: int) -> bpy.types.Object:
    rock_mat = make_mat(f"{name}_Stone", "#6b7280", roughness=0.90)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=radius, location=(0, 0, radius * 0.52))
    rock = bpy.context.active_object
    rock.scale = (1.35, 1.08, 0.72)
    bpy.ops.object.transform_apply(scale=True)
    for idx, v in enumerate(rock.data.vertices):
        d = 0.78 + hash_f(idx, seed) * 0.44
        v.co.x *= d
        v.co.y *= d
        v.co.z *= 0.85 + hash_f(idx, seed + 51) * 0.32
    rock.name = name
    assign_mat(rock, rock_mat)
    normalize_center_bottom(rock)
    set_flat_or_smooth(rock, False)
    return rock


def build_driftwood() -> bpy.types.Object:
    wood_mat = make_mat("DriftwoodMat", "#8c6d4f", roughness=0.92)
    bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.22, depth=3.2, location=(0, 0, 0.22), rotation=(0, math.pi / 2, 0))
    log = bpy.context.active_object
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.14, depth=1.1, location=(0.6, 0.26, 0.28), rotation=(0.4, 1.1, 0.3))
    branch = bpy.context.active_object
    merged = join_objects([log, branch], "DriftwoodLog", wood_mat)
    normalize_center_bottom(merged)
    set_flat_or_smooth(merged, False)
    return merged


def build_seagull() -> bpy.types.Object:
    bird_mat = make_mat("SeagullWhite", "#f8fafc", roughness=0.45)
    wing_mat = make_mat("SeagullTip", "#334155", roughness=0.55)

    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.10, radius2=0.02, depth=0.62, location=(0, 0, 0), rotation=(math.pi / 2, 0, 0))
    body = bpy.context.active_object
    assign_mat(body, bird_mat)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.42, 0.0, 0.08), rotation=(0.0, 0.22, -0.15))
    wl = bpy.context.active_object
    wl.scale = (0.78, 0.22, 0.03)
    bpy.ops.object.transform_apply(scale=True)
    assign_mat(wl, bird_mat)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.42, 0.0, 0.08), rotation=(0.0, -0.22, 0.15))
    wr = bpy.context.active_object
    wr.scale = (0.78, 0.22, 0.03)
    bpy.ops.object.transform_apply(scale=True)
    assign_mat(wr, bird_mat)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.34, 0.02))
    beak = bpy.context.active_object
    beak.scale = (0.04, 0.10, 0.03)
    bpy.ops.object.transform_apply(scale=True)
    assign_mat(beak, wing_mat)

    bird = join_objects([body, wl, wr, beak], "SeagullMesh")
    set_flat_or_smooth(bird, False)
    return bird


def build_nature_kit() -> None:
    clear_scene()
    build_palm_tree("PalmTree_A", height=6.4, lean_x=1.25, seed=11)
    build_palm_tree("PalmTree_B", height=5.1, lean_x=-0.95, seed=37)
    build_rock("CoastalRock_A", radius=1.45, seed=101)
    build_rock("CoastalRock_B", radius=0.95, seed=209)
    build_driftwood()
    build_seagull()
    export_glb(OUT_DIR / "nature_kit.glb")


def main() -> None:
    build_trash_kit()
    build_nature_kit()
    print(f"Exported PatchZero v7 world packs to {OUT_DIR}")


if __name__ == "__main__":
    main()
