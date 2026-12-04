"""Package the current source tree and production build without local-only files."""
from datetime import date
from pathlib import Path
import hashlib
import json
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "release"
STAMP = date.today().strftime("%Y%m%d")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, encoding="utf-8").strip()


def make_zip(name, files, prefix, strip_prefix=""):
    destination = OUTPUT / name
    written = 0
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for relative in sorted(files):
            path = ROOT / relative
            if path.name == ".DS_Store":
                continue
            assert path.is_file(), f"missing package input: {relative}"
            packaged = relative.removeprefix(strip_prefix).replace(chr(92), '/')
            archive.write(path, f"{prefix}/{packaged}")
            written += 1
    with zipfile.ZipFile(destination) as archive:
        assert archive.testzip() is None, f"corrupt ZIP entry in {name}"
    return {
        "file": name,
        "bytes": destination.stat().st_size,
        "files": written,
        "sha256": hashlib.sha256(destination.read_bytes()).hexdigest(),
    }


OUTPUT.mkdir(exist_ok=True)
source_files = {
    name for name in git("ls-files", "--cached", "--others", "--exclude-standard").splitlines()
    if (ROOT / name).is_file()
}
excluded = {".git", ".oil-ui", "_debug", "node_modules", "dist", "release", "verification"}
source_files = {
    name for name in source_files
    if not (set(Path(name).parts) & excluded)
    and not Path(name).name.startswith(".env")
}
required = {"README.md", "package.json", "package-lock.json", "public/campus/campus.glb", "src/world/campus-level.js"}
assert required <= source_files, f"missing source files: {sorted(required - source_files)}"
web_files = [path.relative_to(ROOT).as_posix() for path in (ROOT / "dist").rglob("*") if path.is_file()]
assert "dist/index.html" in web_files, "run npm run build before packaging"

manifest = {
    "baseRevision": git("rev-parse", "HEAD"),
    "sourceRepository": "https://github.com/Augusto-Luo/Lockdown-survival",
    "packages": [
        make_zip(f"lockdown-survival-source-{STAMP}.zip", source_files, "Lockdown-survival"),
        make_zip(f"lockdown-survival-web-{STAMP}.zip", web_files, "Lockdown-survival-web", "dist/"),
    ],
}
(OUTPUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
print(json.dumps(manifest, ensure_ascii=False, indent=2))
