"""Package the portable app using Python's standard library (build time only)."""
import hashlib
import json
import pathlib
import stat
import sys
import tarfile
import zipfile

if len(sys.argv) > 1:
    if len(sys.argv) != 4 or sys.argv[1] != "--extract":
        raise SystemExit("Usage: archive-desktop.py [--extract archive destination]")
    archive = pathlib.Path(sys.argv[2]).resolve()
    destination = pathlib.Path(sys.argv[3]).resolve()
    destination.mkdir(parents=True, exist_ok=True)
    def safe_target(name):
        target = (destination / name).resolve()
        if target == destination or destination not in target.parents:
            raise ValueError(f"Unsafe archive member: {name}")
        return target
    if archive.suffix == ".zip":
        with zipfile.ZipFile(archive) as source:
            for entry in source.infolist():
                target = safe_target(entry.filename)
                mode = entry.external_attr >> 16
                if stat.S_ISLNK(mode):
                    raise ValueError("Portable packages must not contain symlinks")
                if entry.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                else:
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(source.read(entry))
                    if mode:
                        target.chmod(mode & 0o777)
    else:
        with tarfile.open(archive, "r:gz") as source:
            for entry in source.getmembers():
                safe_target(entry.name)
                if not (entry.isdir() or entry.isfile()):
                    raise ValueError("Portable packages must contain only directories and files")
            source.extractall(destination)
    print(f"Extracted {archive.name}")
    raise SystemExit(0)

root = pathlib.Path(__file__).resolve().parent.parent
directory = root / "dist-desktop" / "PageGate"
metadata = json.loads((directory / "build.json").read_text(encoding="utf-8"))
platform = {"win32": "Windows", "darwin": "macOS", "linux": "Linux"}[metadata["platform"]]
stem = f"PageGate-{platform}-{metadata['arch']}"

if platform == "Linux":
    archive = directory.parent / f"{stem}.tar.gz"
    with tarfile.open(archive, "w:gz") as output:
        output.add(directory, arcname="PageGate")
else:
    archive = directory.parent / f"{stem}.zip"
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as output:
        for entry in sorted(directory.rglob("*")):
            if entry.is_file():
                output.write(entry, pathlib.Path("PageGate") / entry.relative_to(directory))

hasher = hashlib.sha256()
with archive.open("rb") as source:
    while chunk := source.read(1024 * 1024):
        hasher.update(chunk)
digest = hasher.hexdigest()
(directory.parent / f"{archive.name}.sha256").write_text(f"{digest}  {archive.name}\n", encoding="utf-8")
print(f"Created {archive.name} ({archive.stat().st_size:,} bytes), SHA-256 {digest}")
