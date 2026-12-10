"""Minimal numpy GLB reader/writer for the runtime campus model (no Blender needed)."""
import json
import struct

import numpy as np

COMPONENT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


class GLB:
    def __init__(self, path):
        raw = open(path, "rb").read()
        magic, version, length = struct.unpack_from("<4sII", raw)
        assert magic == b"glTF" and version == 2
        jlen, jtype = struct.unpack_from("<II", raw, 12)
        self.json = json.loads(raw[20:20 + jlen])
        blen, _ = struct.unpack_from("<II", raw, 20 + jlen)
        self.bin = raw[28 + jlen:28 + jlen + blen]

    def accessor(self, index):
        a = self.json["accessors"][index]
        view = self.json["bufferViews"][a["bufferView"]]
        dtype = np.dtype(COMPONENT[a["componentType"]])
        width = WIDTH[a["type"]]
        stride = view.get("byteStride", width * dtype.itemsize)
        assert stride == width * dtype.itemsize, "interleaved buffers are not used by the campus export"
        offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        arr = np.frombuffer(self.bin, dtype=dtype, count=a["count"] * width, offset=offset)
        return arr.reshape(-1, width) if width > 1 else arr

    def view_bytes(self, index):
        view = self.json["bufferViews"][index]
        start = view.get("byteOffset", 0)
        return self.bin[start:start + view["byteLength"]]


class GLBWriter:
    """Accumulates one binary buffer; every accessor gets its own tightly packed view."""

    def __init__(self):
        self.parts = []
        self.size = 0
        self.json = {
            "asset": {"version": "2.0", "generator": "lockdown tools/map/export_runtime.py"},
            "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [],
            "materials": [], "accessors": [], "bufferViews": [], "buffers": [],
        }

    def _view(self, data, target=None):
        pad = (-self.size) % 4
        if pad:
            self.parts.append(b"\0" * pad)
            self.size += pad
        view = {"buffer": 0, "byteOffset": self.size, "byteLength": len(data)}
        if target:
            view["target"] = target
        self.parts.append(data)
        self.size += len(data)
        self.json["bufferViews"].append(view)
        return len(self.json["bufferViews"]) - 1

    def raw_view(self, data):
        return self._view(bytes(data))

    def accessor(self, array, kind, target=None, bounds=False):
        array = np.ascontiguousarray(array)
        comp = {np.dtype(np.float32): 5126, np.dtype(np.uint32): 5125,
                np.dtype(np.uint16): 5123}[array.dtype]
        view = self._view(array.tobytes(), target)
        count = array.shape[0]
        acc = {"bufferView": view, "componentType": comp, "count": int(count), "type": kind}
        if bounds:
            flat = array.reshape(count, -1)
            acc["min"] = [float(v) for v in flat.min(0)]
            acc["max"] = [float(v) for v in flat.max(0)]
        self.json["accessors"].append(acc)
        return len(self.json["accessors"]) - 1

    def add_primitive_mesh(self, name, material, pos, nrm, idx, uv=None):
        attrs = {
            "POSITION": self.accessor(pos.astype(np.float32), "VEC3", 34962, bounds=True),
            "NORMAL": self.accessor(nrm.astype(np.float32), "VEC3", 34962),
        }
        if uv is not None:
            attrs["TEXCOORD_0"] = self.accessor(uv.astype(np.float32), "VEC2", 34962)
        indices = self.accessor(idx.astype(np.uint32).reshape(-1), "SCALAR", 34963)
        self.json["meshes"].append({"primitives": [{"attributes": attrs, "indices": indices,
                                                    "material": material}]})
        self.json["nodes"].append({"name": name, "mesh": len(self.json["meshes"]) - 1})
        self.json["scenes"][0]["nodes"].append(len(self.json["nodes"]) - 1)

    def write(self, path):
        if "extensionsUsed" in self.json and not self.json["extensionsUsed"]:
            del self.json["extensionsUsed"]
        binary = b"".join(self.parts)
        binary += b"\0" * ((-len(binary)) % 4)
        self.json["buffers"] = [{"byteLength": len(binary)}]
        text = json.dumps(self.json, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        text += b" " * ((-len(text)) % 4)
        total = 12 + 8 + len(text) + 8 + len(binary)
        with open(path, "wb") as out:
            out.write(struct.pack("<4sII", b"glTF", 2, total))
            out.write(struct.pack("<II", len(text), 0x4E4F534A))
            out.write(text)
            out.write(struct.pack("<II", len(binary), 0x004E4942))
            out.write(binary)
        return total


def vertex_keys(points):
    """Pack millimetre-rounded game positions into int64 keys (±1 km on each axis)."""
    q = np.round(np.asarray(points, dtype=np.float64) * 1000.0).astype(np.int64) + (1 << 20)
    return (q[:, 0] << 42) | (q[:, 1] << 21) | q[:, 2]
