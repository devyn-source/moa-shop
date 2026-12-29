"""Rebuild the duck canvas using the same yarn field as the other garments."""
from pathlib import Path
import subprocess
import sys

if __name__ == "__main__":
    script = Path(__file__).resolve().with_name("studio-yarns.py")
    subprocess.run([sys.executable, script, *sys.argv[1:], "jacket-canvas"], check=True)
