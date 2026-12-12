"""Build the optional airframe LOD kernel without fetching dependencies.

The normal web and standalone builds need no Rust installation. For a Rust
build install Cargo and the wasm32-unknown-unknown standard library, then set
AIRFRAME_RUST_LOD=1 for both tools/build-web.py and tools/standalone.py.
Running this module directly compiles and checks the kernel in isolation.
"""
import hashlib
import os
from pathlib import Path
import subprocess

from release_public import ROOT, scan

CRATE = ROOT / "rust/geometry-kernel"
TARGET = "wasm32-unknown-unknown"
BUILD = ROOT / ".phase16-kernel/target"
# The standalone loader infers the group from the file prefix, like liveries.
ASSET = "kernel/kernel-lod"
META = '<meta name="geometry-kernel" content="rust-lod">'


def build_kernel():
    # Keep the path mapping a single argument even with spaces in the checkout.
    # Use an ignored directory, never rust/geometry-kernel/target or dist/.
    env = os.environ.copy()
    env["CARGO_ENCODED_RUSTFLAGS"] = f"--remap-path-prefix={ROOT}=."
    try:
        subprocess.run(["cargo", "build", "--release", "--locked", "--offline",
                        "--target", TARGET, "--target-dir", str(BUILD)],
                       cwd=CRATE, env=env, check=True)
    except FileNotFoundError as error:
        raise SystemExit(f"Rust LOD requires Cargo and {TARGET}: {error}") from error
    path = BUILD / TARGET / "release/geometry_kernel.wasm"
    binary = path.read_bytes()
    if not binary.startswith(b"\0asm\x01\0\0\0"):
        raise ValueError("Invalid geometry kernel header")
    findings = scan([path])
    if findings:
        raise ValueError("Private values in Wasm kernel: " + str(findings[:20]))
    print(f"{ASSET}: {len(binary)} bytes, sha256 {hashlib.sha256(binary).hexdigest()}")
    return binary


def optional_kernel():
    selection = os.getenv("AIRFRAME_RUST_LOD", "0")
    if selection not in {"0", "1"}:
        raise ValueError("AIRFRAME_RUST_LOD must be 0 (JavaScript) or 1 (Rust experiment)")
    # An explicit Rust build must never silently produce the JS control.
    return build_kernel() if selection == "1" else None


if __name__ == "__main__":
    build_kernel()
