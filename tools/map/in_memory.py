"""Run before other pipeline scripts in the same Blender: they change the open scene, nothing is saved.

    Blender -b lockdown-marathon.blend --python in_memory.py --python relay_works.py --python export_runtime.py

scripts/map-chain.mjs puts it first in a region export, so trying an art pass never touches the styled blend."""
import bpy

bpy.app.driver_namespace["lockdown_in_memory"] = True
