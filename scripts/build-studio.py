"""Build the nine review meshes and their diffuse lighting.

    python3 scripts/build-studio.py
    python3 scripts/build-studio.py --dest /tmp/review --rays 128 quarter-zip
    python3 scripts/studio-yarns.py --dest /tmp/review

Run on the studio workstation with NumPy, SciPy, a C++17 compiler, Node
and gltf-transform 4.5.1 on PATH. Install this repository's Node packages
first. The preview command sends all exports to a separate directory.
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
MODELS = {
    "heavyweight-tee": ("box-tee.py", "--style", "heavyweight-tee", "--dest"),
    "vintage-cut-tee": ("box-tee.py", "--style", "vintage-cut-tee", "--dest"),
    "heavyweight-hoodie": ("hoodie.py",),
    "quarter-zip": ("studio-outerwear.py", "quarter-zip"),
    "track-jacket": ("track-shell.py", "--dest"),
    "work-jacket": ("finish-work-jacket.py", "--samples", "0", "--dest"),
    "hooded-petrol-jacket": ("studio-outerwear.py", "hooded-petrol-jacket"),
    "rib-knit-beanie": ("knit-beanie.py", "--dest"),
    "standard-tote": ("canvas-tote.py", "--dest"),
}


def build(styles, destination, rays):
    if shutil.which("gltf-transform") is None:
        raise SystemExit("Add @gltf-transform/cli 4.5.1 to PATH before building.")
    with tempfile.TemporaryDirectory(prefix="moa-studio-") as tmp:
        work = Path(tmp)
        source = work / "source"
        stage = work / "public" / "studio3d"
        for group in ("models", "development"):
            (stage / group).mkdir(parents=True)
        exe = work / "visibility"
        subprocess.run([os.environ.get("CXX", "c++"), "-O3", "-std=c++17", "-fno-math-errno",
                        "-pthread", SCRIPTS / "studio-transfer.cpp", "-o", exe], check=True)
        for style in styles:
            script, *args = MODELS[style]
            # The builders hold their cut panels in memory until export.
            # Start each in its own process so a second style starts clean.
            subprocess.run([sys.executable, SCRIPTS / script, *args, source], cwd=ROOT, check=True)
        # Register and shape the cloth before calculating light visibility.
        subprocess.run(["node", SCRIPTS / "studio-capture-uv.mjs", source / "models",
                        source / "models", *styles], cwd=work, check=True,
                       env={**os.environ, "PYTHON": sys.executable})
        (work / "cache").mkdir()
        subprocess.run([os.environ.get("CXX", "c++"), "-O3", "-std=c++17", "-shared", "-fPIC",
                        SCRIPTS / "studio-pose.cpp", "-o", work / "field.so"], check=True)
        def pose_step(action):
            subprocess.run(["node", SCRIPTS / "studio-pose.mjs", action, source / "models", *styles],
                           cwd=work, check=True)
        pose_step("read")
        subprocess.run([sys.executable, SCRIPTS / "studio_pose.py", *styles], cwd=work, check=True)
        pose_step("write")
        subprocess.run(["node", SCRIPTS / "studio-transfer.mjs", exe, source / "models",
                        str(rays), *styles], cwd=work, check=True)
        pose_step("finish")
        # Only install complete runs. The lamp data and garment must agree.
        results = list(stage.rglob("*.glb"))
        if {p.stem for p in results} != set(styles):
            raise RuntimeError("Incomplete studio export")
        for item in results + list(stage.glob("contact-*.webp")):
            dst = destination / item.relative_to(stage)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(item, dst)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--dest", type=Path, default=ROOT / "public" / "studio3d")
    cli.add_argument("--rays", type=int, default=3072)
    cli.add_argument("styles", nargs="*", help=", ".join(MODELS))
    options = cli.parse_args()
    unknown = set(options.styles) - set(MODELS)
    if unknown:
        cli.error("Unknown style " + ", ".join(sorted(unknown)))
    if not 32 <= options.rays <= 65536:
        cli.error("Expected between 32 and 65536 rays per vertex.")
    build(list(dict.fromkeys(options.styles or MODELS)), options.dest, options.rays)
