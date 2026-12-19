"""Deterministic Blender 4.5 LTS generator for PatchZero 3D v3 (Pacific Garbage Continent).

Run headless:
    blender.exe --background --python scripts/build_island_assets.py
Outputs non-Draco < 450 KB .glb files under public/models/ with clean local pivot origins.
"""

from __future__ import annotations

import math
from pathlib import Path

import bpy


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


def add_bevel(obj: bpy.types.Object, width: float = 0.025, segments: int = 2) -> None:
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"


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


def add_cylinder(
    name: str,
    radius: float,
    depth: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    vertices: int = 12,
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    smooth_obj(obj)
    return obj


def add_cone(
    name: str,
    r1: float,
    r2: float,
    depth: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    vertices: int = 12,
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices,
        radius1=r1,
        radius2=r2,
        depth=depth,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    smooth_obj(obj)
    return obj


def add_box(
    name: str,
    size: tuple[float, float, float],
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.02,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=2)
    assign_mat(obj, mat)
    return obj


def add_sphere(
    name: str,
    radius: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    segments: int = 14,
    rings: int = 10,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments,
        ring_count=rings,
        radius=radius,
        location=location,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    assign_mat(obj, mat)
    smooth_obj(obj)
    return obj


def build_salvage_hub() -> None:
    """Central Pacific Salvage Platform Hub (replaces old tropical island)."""
    clear_scene()
    hull_mat = make_mat("HubHullSteel", "#273240", roughness=0.52, metallic=0.68)
    deck_mat = make_mat("HubDeckSlate", "#1c2530", roughness=0.62, metallic=0.45)
    caution_mat = make_mat("HubCautionAmber", "#d97706", roughness=0.45, metallic=0.2)
    crane_mat = make_mat("HubCraneSteel", "#94a3b8", roughness=0.38, metallic=0.75)
    beacon_mat = make_mat(
        "HubBeaconGlow", "#2dd4bf", roughness=0.18, metallic=0.1, emission_hex="#14b8a6", emission_strength=2.4
    )

    # Multi-tier octagonal salvage pontoon base
    add_cylinder("HubPontoonBase", 5.8, 1.15, (0.0, 0.0, 1.85), hull_mat, vertices=8)
    add_cylinder("HubDeckPlate", 5.2, 0.32, (0.0, 0.0, 2.55), deck_mat, vertices=8)
    add_cylinder("HubHazardRing", 5.45, 0.16, (0.0, 0.0, 2.42), caution_mat, vertices=8)

    # Perimeter bumper bollards
    for i in range(8):
        ang = (i / 8.0) * math.tau + math.pi / 8.0
        bx = math.cos(ang) * 4.85
        by = math.sin(ang) * 4.85
        add_cylinder(f"HubBollard_{i}", 0.24, 0.9, (bx, by, 3.05), caution_mat, vertices=8)

    # Central command core + gantry spire
    add_box("HubCommandCabin", (3.2, 2.8, 2.4), (0.0, 0.0, 3.9), hull_mat, bevel=0.06)
    add_box("HubCabinTrim", (3.34, 2.94, 0.28), (0.0, 0.0, 4.9), caution_mat, bevel=0.02)
    add_cylinder("HubMastLower", 0.65, 3.4, (0.0, 0.0, 6.7), crane_mat, vertices=10)
    add_cylinder("HubMastUpper", 0.34, 2.6, (0.0, 0.0, 9.6), crane_mat, vertices=10)

    # Rotating radar/scanner assembly (child of HubRadar empty)
    radar_root = bpy.data.objects.new("HubRadar", None)
    radar_root.location = (0.0, 0.0, 10.95)
    bpy.context.collection.objects.link(radar_root)

    bar = add_box("RadarArm", (2.4, 0.22, 0.22), (0.0, 0.0, 0.0), beacon_mat, bevel=0.02)
    bar.parent = radar_root
    dish_l = add_box("RadarFinL", (0.18, 0.55, 0.42), (-1.1, 0.0, 0.0), crane_mat, bevel=0.02)
    dish_l.parent = radar_root
    dish_r = add_box("RadarFinR", (0.18, 0.55, 0.42), (1.1, 0.0, 0.0), crane_mat, bevel=0.02)
    dish_r.parent = radar_root
    orb = add_sphere("HubBeaconCore", 0.48, (0.0, 0.0, 11.55), beacon_mat, segments=12, rings=8)

    # Dual salvage crane booms extending over inner yard
    for idx, (ang, span) in enumerate([(0.65, 4.6), (-2.45, 4.6)]):
        cx = math.cos(ang) * 1.4
        cy = math.sin(ang) * 1.4
        boom = add_box(
            f"CraneBoom_{idx}",
            (span, 0.38, 0.42),
            (cx, cy, 7.2),
            caution_mat,
            rotation=(0.0, -0.34, ang),
            bevel=0.03,
        )
        _ = boom

    _ = orb
    export_glb(OUT_DIR / "salvage_hub.glb")


def build_eco_runner() -> None:
    """Detailed stylized Reclaimer salvage operative with articulated limbs & spinning turbine pack."""
    clear_scene()
    suit_mat = make_mat("RunnerSuit", "#14b8a6", roughness=0.38, metallic=0.18)
    armor_mat = make_mat("RunnerArmor", "#1e293b", roughness=0.42, metallic=0.65)
    accent_mat = make_mat("RunnerAccent", "#f59e0b", roughness=0.35, metallic=0.25)
    visor_mat = make_mat(
        "RunnerVisor", "#38bdf8", roughness=0.12, metallic=0.35, emission_hex="#38bdf8", emission_strength=1.2
    )
    monad_mat = make_mat("MonadTank", "#475569", roughness=0.32, metallic=0.72)
    glow_mat = make_mat(
        "TankEnergy", "#2dd4bf", roughness=0.18, emission_hex="#2dd4bf", emission_strength=2.0
    )
    metal_mat = make_mat("NozzleMetal", "#cbd5e1", roughness=0.24, metallic=0.84)
    boot_mat = make_mat("RunnerBoot", "#0f172a", roughness=0.58, metallic=0.3)

    # Character faces +Z in Three.js => -Y in Blender
    # Torso & Chest Armor
    add_box("Torso", (0.58, 0.36, 0.64), (0.0, 0.0, 1.02), suit_mat, bevel=0.04)
    add_box("ChestPlate", (0.52, 0.40, 0.38), (0.0, -0.02, 1.12), armor_mat, bevel=0.03)
    add_box("ChestCore", (0.18, 0.06, 0.18), (0.0, -0.22, 1.14), glow_mat, bevel=0.015)
    add_box("PelvisBelt", (0.56, 0.38, 0.16), (0.0, 0.0, 0.70), accent_mat, bevel=0.02)

    # Shoulder Pauldrons
    add_sphere("ShoulderL", 0.17, (-0.36, 0.0, 1.28), armor_mat, segments=10, rings=8, scale=(1.1, 1.05, 0.9))
    add_sphere("ShoulderR", 0.17, (0.36, 0.0, 1.28), armor_mat, segments=10, rings=8, scale=(1.1, 1.05, 0.9))

    # Helmet & Curved Visor
    add_sphere("Helmet", 0.31, (0.0, 0.02, 1.62), suit_mat, segments=14, rings=10, scale=(1.0, 1.08, 0.96))
    add_box("HelmetCrest", (0.12, 0.38, 0.12), (0.0, 0.04, 1.88), accent_mat, bevel=0.02)
    add_box("Visor", (0.44, 0.22, 0.17), (0.0, -0.22, 1.60), visor_mat, bevel=0.03)

    # Articulated Legs pivoted cleanly at hip height (z = 0.66)
    for leg_name, lx in (("LeftLeg", -0.17), ("RightLeg", 0.17)):
        leg_root = bpy.data.objects.new(leg_name, None)
        leg_root.location = (lx, 0.0, 0.66)
        bpy.context.collection.objects.link(leg_root)

        thigh = add_cylinder(f"{leg_name}_Shin", 0.105, 0.54, (0.0, 0.0, 0.0), armor_mat, vertices=10)
        for v in thigh.data.vertices:
            v.co.z -= 0.27
        thigh.parent = leg_root

        boot = add_box(f"{leg_name}_Boot", (0.20, 0.30, 0.16), (0.0, -0.04, -0.58), boot_mat, bevel=0.025)
        boot.parent = leg_root

    # Articulated Left Arm pivoted at shoulder (z = 1.24)
    left_arm = bpy.data.objects.new("LeftArm", None)
    left_arm.location = (-0.38, 0.0, 1.24)
    bpy.context.collection.objects.link(left_arm)
    l_limb = add_cylinder("LeftArm_Mesh", 0.085, 0.50, (0.0, 0.0, 0.0), suit_mat, vertices=10)
    for v in l_limb.data.vertices:
        v.co.z -= 0.25
    l_limb.parent = left_arm
    l_glove = add_sphere("LeftGlove", 0.105, (0.0, 0.0, -0.50), armor_mat, segments=8, rings=6)
    l_glove.parent = left_arm

    # Right Arm holding vacuum manifold
    right_arm = bpy.data.objects.new("RightArm", None)
    right_arm.location = (0.38, 0.0, 1.24)
    bpy.context.collection.objects.link(right_arm)
    r_limb = add_cylinder(
        "RightArm_Mesh",
        0.085,
        0.48,
        (0.0, 0.0, 0.0),
        suit_mat,
        vertices=10,
        rotation=(math.radians(48), 0.0, 0.0),
    )
    for v in r_limb.data.vertices:
        v.co.z -= 0.20
    r_limb.parent = right_arm

    # Twin-Canister Monad Backpack Vacuum Unit (+Y in Blender = back)
    add_box("BackpackFrame", (0.46, 0.24, 0.56), (0.0, 0.28, 1.05), armor_mat, bevel=0.03)
    add_cylinder("TankLeft", 0.11, 0.54, (-0.13, 0.36, 1.08), monad_mat, vertices=12)
    add_cylinder("TankRight", 0.11, 0.54, (0.13, 0.36, 1.08), monad_mat, vertices=12)
    add_cylinder("TankGlowL", 0.115, 0.18, (-0.13, 0.36, 1.12), glow_mat, vertices=12)
    add_cylinder("TankGlowR", 0.115, 0.18, (0.13, 0.36, 1.12), glow_mat, vertices=12)

    # Spinning Turbine Rotor on Backpack Center
    turbine = bpy.data.objects.new("TurbineFan", None)
    turbine.location = (0.0, 0.44, 1.08)
    bpy.context.collection.objects.link(turbine)
    hub = add_cylinder("TurbineHub", 0.07, 0.08, (0.0, 0.0, 0.0), accent_mat, vertices=10, rotation=(math.pi / 2, 0, 0))
    hub.parent = turbine
    for bi in range(4):
        ang = bi * (math.pi / 2)
        blade = add_box(
            f"TurbineBlade_{bi}",
            (0.05, 0.02, 0.22),
            (math.cos(ang) * 0.11, 0.0, math.sin(ang) * 0.11),
            metal_mat,
            rotation=(0.0, ang + math.pi / 2, 0.0),
            bevel=0.005,
        )
        blade.parent = turbine

    # Heavy Ribbed Vacuum Tube & Flared Nozzle extending forward (-Y in Blender)
    add_cylinder(
        "VacuumTube",
        0.075,
        0.74,
        (0.36, -0.26, 0.88),
        metal_mat,
        vertices=12,
        rotation=(math.radians(84), 0.0, 0.0),
    )
    add_cylinder(
        "VacuumCollar",
        0.115,
        0.14,
        (0.36, -0.56, 0.84),
        armor_mat,
        vertices=12,
        rotation=(math.radians(84), 0.0, 0.0),
    )
    add_cone(
        "VacuumNozzle",
        0.10,
        0.26,
        0.38,
        (0.36, -0.76, 0.82),
        accent_mat,
        vertices=14,
        rotation=(math.radians(90), 0.0, 0.0),
    )

    export_glb(OUT_DIR / "eco_runner.glb")


def build_trash_props() -> None:
    clear_scene()
    plastic_mat = make_mat("PlasticBlue", "#0ea5e9", roughness=0.28, metallic=0.08)
    plastic_alt = make_mat("PlasticCrate", "#38bdf8", roughness=0.45, metallic=0.05)
    cap_mat = make_mat("PlasticCap", "#ef4444", roughness=0.42)
    net_mat = make_mat("GhostNetRope", "#b45309", roughness=0.88)
    buoy_mat = make_mat("NetBuoy", "#f97316", roughness=0.44)
    barrel_mat = make_mat("ToxicDrum", "#991b1b", roughness=0.42, metallic=0.55)
    hazard_mat = make_mat("ToxicGlow", "#84cc16", roughness=0.2, emission_hex="#84cc16", emission_strength=2.1)
    boss_steel_mat = make_mat("BossSteel", "#1e293b", roughness=0.45, metallic=0.72)
    boss_rust_mat = make_mat("BossRust", "#7c2d12", roughness=0.68, metallic=0.4)
    boss_core_mat = make_mat("BossCoreGlow", "#f59e0b", roughness=0.18, emission_hex="#f59e0b", emission_strength=2.5)

    # 1. PlasticCluster: Strapped compacted plastic bale + crushed bottles
    plastic_root = bpy.data.objects.new("PlasticCluster", None)
    bpy.context.collection.objects.link(plastic_root)
    bale = add_box("CompactedBale", (0.85, 0.72, 0.44), (0.0, 0.0, 0.22), plastic_alt, bevel=0.05)
    bale.parent = plastic_root
    for i, (ox, oy, rot_z) in enumerate([(-0.24, 0.14, 0.4), (0.24, -0.12, -0.5), (0.02, 0.22, 1.1)]):
        b = add_cylinder(
            f"Bottle_{i}", 0.15, 0.56, (ox, oy, 0.54), plastic_mat, vertices=10, rotation=(0.38, 0.25, rot_z)
        )
        b.parent = plastic_root
        c = add_cylinder(
            f"BottleCap_{i}", 0.08, 0.11, (ox, oy, 0.80), cap_mat, vertices=8, rotation=(0.38, 0.25, rot_z)
        )
        c.parent = plastic_root

    # 2. GhostNet: Tangled industrial net mound + buoys + anchor hook
    net_root = bpy.data.objects.new("GhostNet", None)
    bpy.context.collection.objects.link(net_root)
    blob = add_sphere("NetMound", 0.68, (0.0, 0.0, 0.28), net_mat, segments=12, rings=8, scale=(1.25, 1.05, 0.58))
    blob.parent = net_root
    for i, (bx, by) in enumerate([(-0.44, 0.26), (0.44, -0.22), (0.08, -0.44)]):
        buoy = add_sphere(f"NetBuoy_{i}", 0.17, (bx, by, 0.34), buoy_mat, segments=10, rings=7)
        buoy.parent = net_root

    # 3. ToxicBarrel: Ribbed steel drum with hazard bands & glowing sludge spill
    barrel_root = bpy.data.objects.new("ToxicBarrel", None)
    bpy.context.collection.objects.link(barrel_root)
    drum = add_cylinder("BarrelBody", 0.44, 1.08, (0.0, 0.0, 0.54), barrel_mat, vertices=16)
    drum.parent = barrel_root
    ring_m = add_cylinder("BarrelGlowRing", 0.465, 0.22, (0.0, 0.0, 0.56), hazard_mat, vertices=16)
    ring_m.parent = barrel_root
    for rz in (0.28, 0.82, 1.04):
        rib = add_cylinder(f"BarrelRib_{rz}", 0.465, 0.06, (0.0, 0.0, rz), boss_steel_mat, vertices=16)
        rib.parent = barrel_root
    spill = add_cylinder("ToxicSpill", 0.78, 0.04, (0.12, -0.08, 0.03), hazard_mat, vertices=14)
    spill.parent = barrel_root

    # 4. MegaBossContainer: Heavy corrugated salvage container boss (10.4m x 5.2m x 3.6m)
    boss_root = bpy.data.objects.new("MegaBossContainer", None)
    bpy.context.collection.objects.link(boss_root)
    hull = add_box("BossHull", (10.2, 5.0, 3.2), (0.0, 0.0, 1.6), boss_steel_mat, bevel=0.08)
    hull.parent = boss_root
    rust_band = add_box("BossRustBand", (10.34, 5.14, 0.65), (0.0, 0.0, 1.65), boss_rust_mat, bevel=0.03)
    rust_band.parent = boss_root
    # Corrugation ribs along side walls
    for rx in range(-4, 5):
        rib = add_box(f"BossRib_{rx}", (0.26, 5.22, 2.95), (rx * 1.05, 0.0, 1.6), boss_steel_mat, bevel=0.02)
        rib.parent = boss_root
    # Twin glowing hazardous reactor pods on roof
    for cx in (-2.4, 2.4):
        pod = add_cylinder(f"BossPod_{cx}", 1.05, 0.85, (cx, 0.0, 3.45), boss_core_mat, vertices=14)
        pod.parent = boss_root

    export_glb(OUT_DIR / "trash_props.glb")


def main() -> None:
    build_salvage_hub()
    build_eco_runner()
    build_trash_props()
    print(f"Exported upgraded Pacific Garbage Continent GLB assets to {OUT_DIR}")


if __name__ == "__main__":
    main()
