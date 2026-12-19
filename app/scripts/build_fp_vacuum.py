"""Deterministic Blender 4.5 LTS generator for the First-Person Handheld Industrial Vacuum Nozzle.

Run headless:
    blender.exe --background --python scripts/build_fp_vacuum.py
Outputs non-Draco < 250 KB .glb at public/models/fp_vacuum_nozzle.glb.
"""

from __future__ import annotations

import math
from pathlib import Path
import bpy


OUT_FILE = Path(__file__).resolve().parent.parent / "public" / "models" / "fp_vacuum_nozzle.glb"


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c: tuple[float, float, float]) -> tuple[float, float, float, float]:
    def conv(v: float) -> float:
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return (conv(c[0]), conv(c[1]), conv(c[2]), 1.0)


def make_mat(
    name: str,
    hex_color: str,
    roughness: float = 0.45,
    metallic: float = 0.25,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    h = hex_color.lstrip("#")
    rgb = (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(rgb)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_hex and emission_strength > 0:
        eh = emission_hex.lstrip("#")
        ergb = (int(eh[0:2], 16) / 255.0, int(eh[2:4], 16) / 255.0, int(eh[4:6], 16) / 255.0)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = srgb_to_linear(ergb)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def assign_mat(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


def smooth_obj(obj: bpy.types.Object) -> None:
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_cylinder(name, r, d, loc, mat, verts=16, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    smooth_obj(obj)
    return obj


def add_cone(name, r1, r2, d, loc, mat, verts=16, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    smooth_obj(obj)
    return obj


def add_box(name, size, loc, mat, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = 0.008
    mod.segments = 2
    mod.limit_method = "ANGLE"
    assign_mat(obj, mat)
    return obj


def build_fp_vacuum() -> None:
    """Builds handheld salvage vacuum oriented forward along -Z in Three.js (+Y in Blender)."""
    clear_scene()

    graphite = make_mat("VacGraphite", "#1b1f24", roughness=0.52, metallic=0.62)
    steel = make_mat("VacSteel", "#8e99a6", roughness=0.28, metallic=0.86)
    yellow = make_mat("VacSafetyYellow", "#eab308", roughness=0.36, metallic=0.18)
    rubber = make_mat("VacRubber", "#111316", roughness=0.84, metallic=0.05)
    core_glow = make_mat("VacCoreGlow", "#eab308", roughness=0.2, emission_hex="#eab308", emission_strength=1.8)

    # Note: Blender +Y maps to Three.js -Z (forward into screen!).
    # Main barrel chassis (centered around y = 0..0.45)
    add_cylinder("BarrelBody", 0.068, 0.44, (0.0, 0.16, 0.0), graphite, verts=18, rot=(math.pi / 2, 0.0, 0.0))
    add_box("TopSpineRail", (0.062, 0.34, 0.045), (0.0, 0.12, 0.062), yellow)
    add_box("GripHandle", (0.044, 0.10, 0.15), (0.0, -0.02, -0.095), rubber, rot=(math.radians(-16), 0.0, 0.0))
    add_box("ForeGrip", (0.052, 0.075, 0.11), (-0.055, 0.24, -0.06), rubber, rot=(0.0, math.radians(-28), 0.0))

    # Ribbed intake hose collars along the barrel
    for i in range(6):
        ry = 0.02 + i * 0.055
        add_cylinder(f"HoseRib_{i}", 0.074, 0.018, (0.0, ry, 0.0), rubber, verts=16, rot=(math.pi / 2, 0.0, 0.0))

    # Front flared salvage intake scoop (points forward +Y in Blender -> -Z in Three.js)
    # In Blender cone_add, tip is +Z; rotating X by -pi/2 points tip +Y, so r1 is back, r2 is front lip
    add_cone("IntakeScoop", 0.072, 0.138, 0.22, (0.0, 0.48, 0.0), yellow, verts=18, rot=(-math.pi / 2, 0.0, 0.0))
    add_cylinder("IntakeLipRing", 0.142, 0.028, (0.0, 0.585, 0.0), steel, verts=18, rot=(math.pi / 2, 0.0, 0.0))

    # Inner dark throat + spinning turbine rotor visible inside intake
    add_cylinder("ThroatCollar", 0.088, 0.08, (0.0, 0.42, 0.0), rubber, verts=16, rot=(math.pi / 2, 0.0, 0.0))
    turbine = bpy.data.objects.new("NozzleTurbine", None)
    turbine.location = (0.0, 0.44, 0.0)
    bpy.context.collection.objects.link(turbine)
    hub = add_cylinder("TurbineCore", 0.028, 0.04, (0.0, 0.0, 0.0), core_glow, verts=12, rot=(math.pi / 2, 0.0, 0.0))
    hub.parent = turbine
    for bi in range(6):
        ang = bi * (math.pi / 3.0)
        blade = add_box(
            f"TurbineBlade_{bi}",
            (0.022, 0.014, 0.068),
            (math.cos(ang) * 0.052, 0.0, math.sin(ang) * 0.052),
            steel,
            rot=(0.35, ang, 0.0),
        )
        blade.parent = turbine

    # Rear pressure gauge pod + side canister connection
    add_cylinder("RearMotorCap", 0.075, 0.09, (0.0, -0.075, 0.0), steel, verts=16, rot=(math.pi / 2, 0.0, 0.0))
    add_box("GaugeHousing", (0.048, 0.14, 0.024), (0.0, 0.10, 0.092), graphite)
    add_box("GaugeFill", (0.030, 0.11, 0.012), (0.0, 0.10, 0.102), core_glow)

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_FILE),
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
    print("Exported FP vacuum model:", OUT_FILE, OUT_FILE.stat().st_size, "bytes")


if __name__ == "__main__":
    build_fp_vacuum()
