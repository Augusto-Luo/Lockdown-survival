"""Blender material -> glTF factors, plus the cheap decor palette for buildings outside the
play area. Runs inside Blender (bpy materials) but only reads them.

All colours are linear RGB, as stored by Blender and expected by glTF baseColorFactor.
"""
import colorsys

STYLE_PROP = "lockdown_style"  # set by stylize_play.py on every material it authored/changed


def srgb(hex_or_tuple):
    """'#RRGGBB' or (r,g,b) 0..1 sRGB -> linear tuple."""
    if isinstance(hex_or_tuple, str):
        h = hex_or_tuple.lstrip("#")
        c = tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    else:
        c = hex_or_tuple
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


# Decoration outside the play polygon: muted concrete/graphite/off-white with a dim acid
# accent, so the skyline reads as the same colony without competing with the arena.
DECOR = {
    "asphalt": (srgb("#24262a"), 0.92, 0.0),
    "dark": (srgb("#3a3d42"), 0.85, 0.0),
    "mid": (srgb("#7c7f80"), 0.86, 0.0),
    "light": (srgb("#b9b8b0"), 0.82, 0.0),
    "panel": (srgb("#d9d7cf"), 0.7, 0.0),
    "green": (srgb("#56603e"), 0.95, 0.0),
    "accent": (srgb("#9da833"), 0.7, 0.0),
    "warm": (srgb("#8a5a3c"), 0.85, 0.0),
    "metal": (srgb("#5d6267"), 0.5, 0.6),
    "glass": (srgb("#2c3a42"), 0.18, 0.4),
}


def _principled(mat):
    if not mat.use_nodes or mat.node_tree is None:
        return None
    nodes = mat.node_tree.nodes
    out = next((n for n in nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
    if out and out.inputs["Surface"].is_linked:
        stack, seen = [out.inputs["Surface"].links[0].from_node], set()
        while stack:
            n = stack.pop()
            if n.name in seen:
                continue
            seen.add(n.name)
            if n.type == "BSDF_PRINCIPLED":
                return n
            for i in n.inputs:
                stack.extend(link.from_node for link in i.links)
    return next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)


def _upstream(socket, kinds):
    stack, seen = [l.from_node for l in socket.links], set()
    while stack:
        n = stack.pop()
        if n.name in seen:
            continue
        seen.add(n.name)
        if n.type in kinds:
            return n
        for i in n.inputs:
            stack.extend(l.from_node for l in i.links)
    return None


def _value(bsdf, name, default):
    s = bsdf.inputs.get(name)
    if s is None:
        return default
    if s.is_linked:
        v = _upstream(s, {"VALUE"})
        return v.outputs[0].default_value if v else default
    return s.default_value


def material_params(mat, cat="DRY"):
    """dict(color rgba, metallic, roughness, emissive rgb, emissive_strength, image) from a
    Blender material. Textured base colours report the image and a white factor."""
    p = {"color": tuple(mat.diffuse_color), "metallic": float(mat.metallic),
         "roughness": float(mat.roughness), "emissive": (0, 0, 0), "emissive_strength": 0.0, "image": None}
    bsdf = _principled(mat)
    if bsdf is None:
        return _overrides(mat, p)
    base = bsdf.inputs["Base Color"]
    if base.is_linked:
        tex = _upstream(base, {"TEX_IMAGE"})
        rgb = _upstream(base, {"RGB"})
        if tex is not None and tex.image is not None:
            p["image"] = tex.image
            p["color"] = (1, 1, 1, 1)
        elif rgb is not None:
            p["color"] = tuple(rgb.outputs[0].default_value)
    else:
        p["color"] = tuple(base.default_value)
    p["metallic"] = float(_value(bsdf, "Metallic", p["metallic"]))
    p["roughness"] = float(_value(bsdf, "Roughness", p["roughness"]))
    alpha = float(_value(bsdf, "Alpha", 1.0))
    p["color"] = (*p["color"][:3], alpha)
    em = bsdf.inputs.get("Emission Color")
    strength = float(_value(bsdf, "Emission Strength", 0.0))
    if em is not None and strength > 0 and not em.is_linked:
        c = tuple(em.default_value)[:3]
        if max(c) > 0:
            p["emissive"], p["emissive_strength"] = c, strength
    if cat == "LEAF":
        p["metallic"] = 0.0
    return _overrides(mat, p)


def _overrides(mat, p):
    """stylize_play.py writes its palette as custom properties, so textured and node-mixed
    materials are restyled without touching their node trees (the tint multiplies textures)."""
    tint = mat.get("lockdown_tint")
    if tint is not None:
        p["color"] = (float(tint[0]), float(tint[1]), float(tint[2]), p["color"][3])
    if "lockdown_rough" in mat:
        p["roughness"] = float(mat["lockdown_rough"])
    if "lockdown_metal" in mat:
        p["metallic"] = float(mat["lockdown_metal"])
    emit = mat.get("lockdown_emit")
    if emit is not None:
        p["emissive"], p["emissive_strength"] = tuple(float(v) for v in emit[:3]), float(emit[3])
    return p


def apply_params(gmat, p):
    pbr = gmat.setdefault("pbrMetallicRoughness", {})
    pbr["baseColorFactor"] = [round(float(v), 5) for v in p["color"]]
    pbr["metallicFactor"] = round(min(max(float(p["metallic"]), 0), 1), 4)
    pbr["roughnessFactor"] = round(min(max(float(p["roughness"]), 0.04), 1), 4)
    if p.get("emissive_strength", 0) > 0:
        gmat["emissiveFactor"] = [round(float(v), 5) for v in p["emissive"]]
        if p["emissive_strength"] != 1:
            gmat.setdefault("extensions", {})["KHR_materials_emissive_strength"] = {
                "emissiveStrength": round(float(p["emissive_strength"]), 3)}
    if p["color"][3] < 0.999:
        gmat["alphaMode"] = "BLEND"
    return gmat


def decor_key(mat, cat):
    if cat == "GLASS":
        return "glass"
    if mat is None:
        return "mid"
    p = material_params(mat, cat)
    r, g, b = p["color"][:3]
    if p["image"] is not None:
        r, g, b = 0.35, 0.35, 0.33
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if p["metallic"] > 0.5 and s < 0.35:
        return "metal"
    if s > 0.3 and 0.17 < h < 0.45 and lum < 0.25:
        return "green"
    if s > 0.45 and lum > 0.05:
        return "warm" if h < 0.12 or h > 0.92 else "accent"
    if lum < 0.025:
        return "asphalt"
    if lum < 0.09:
        return "dark"
    if lum < 0.3:
        return "mid"
    return "panel" if lum > 0.55 else "light"


def decor_material(name, key, cat):
    color, rough, metal = DECOR[key]
    mat = {"name": name, "pbrMetallicRoughness": {
        "baseColorFactor": [round(c, 5) for c in color] + [1.0],
        "metallicFactor": metal, "roughnessFactor": rough}}
    if cat in ("ROOF", "GLASS"):
        mat["doubleSided"] = True
    return mat
