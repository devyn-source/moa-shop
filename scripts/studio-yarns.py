"""Build the woven and knit fields used by components/studio3d/cloth.ts.

    python3 scripts/studio-yarns.py
    python3 scripts/studio-yarns.py --dest /tmp/swatches fleece trim-rib

Requires a C++17 compiler and Python with NumPy, SciPy and Pillow. Each
sample is a linear material field, so preserve all four channels losslessly.
"""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parent / "public" / "studio3d"
BODIES = ("jersey", "fleece", "canvas", "jacket-canvas", "nylon")
TRIMS = ("corduroy", "thermal", "blanket")
RIBS = ("wool", "trim-rib")
ALL = BODIES + TRIMS + RIBS


def compile_field(source, program, *options):
    subprocess.run([os.environ.get('CXX', 'c++'), "-O3", "-std=c++17", *options,
                    HERE / source, "-o", program], check=True)


def build(materials, output):
    with tempfile.TemporaryDirectory(prefix="moa-yarns-") as name:
        tmp = Path(name)
        swatches = tmp / "swatches"
        for material in materials:
            raw = tmp / (material + ".bin")
            if material in RIBS:
                single = material == "trim-rib"
                knit = tmp / "knit"
                compile_field("knit-loop.cpp", knit, *(["-DSINGLE_RIB"] if single else []))
                subprocess.run([knit, "1024" if single else "2048", raw], check=True)
                subprocess.run([sys.executable, HERE / "knit-swatch.py", raw, output / (material + ".webp"),
                                *(["--single"] if single else [])], check=True)
            else:
                if not swatches.exists():
                    compile_field("textile-field.cpp", swatches)
                subprocess.run([swatches, material, "3072", raw], check=True)
                resolution = 512 if material in TRIMS else 1024
                subprocess.run([sys.executable, HERE / "resolve-swatch.py", tmp, output, material,
                                "--resolution", str(resolution)], check=True)
            raw.unlink()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--dest", type=Path, default=OUTPUT)
    cli.add_argument("materials", nargs="*", help=", ".join(ALL))
    args = cli.parse_args()
    unknown = set(args.materials) - set(ALL)
    if unknown:
        cli.error("Unknown material " + ", ".join(sorted(unknown)))
    build(args.materials or ALL, args.dest)
