"""Bake separate basalt blocks from the crust reference for the lava shaders."""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage


def bake():
    terrain = Path(__file__).resolve().parents[1] / "public/assets/terrain"
    source = np.asarray(Image.open(terrain / "crisol-lava-crust.webp").convert("RGB"), dtype=float)
    # Split the photograph at its incandescent seams. Opening removes hair-thin
    # bridges between slabs, while retaining the broken outlines of the source.
    cold = source[:, :, 0] - source[:, :, 2] < 32
    cold = ndimage.binary_opening(np.pad(cold, 4, mode="symmetric"), iterations=2)[4:-4, 4:-4]
    labels, count = ndimage.label(cold)
    sizes = np.bincount(labels.ravel())
    cold &= sizes[labels] >= 24
    labels, count = ndimage.label(cold)

    # The renderer mirrors this tile. Mirror distance queries too, so pieces
    # crossing the edge don't gain a rectangular fracture at their boundary.
    pad = 144
    region = np.s_[pad:-pad, pad:-pad]
    padded = np.pad(cold, pad, mode="symmetric")
    inner = ndimage.distance_transform_edt(padded)[region]
    outer, nearest = ndimage.distance_transform_edt(~padded, return_indices=True)
    neighbours = tuple(axis[region] for axis in nearest)
    owner = np.pad(labels, pad, mode="symmetric")[neighbours]
    phase = np.random.default_rng(473).integers(0, 256, count + 1)
    radius = np.zeros(count + 1)
    radius[1:] = ndimage.maximum(inner, labels, np.arange(1, count + 1))

    # R carries only neutral stone grain. G and B belong to the individual
    # block (fusion phase and inradius). Alpha is signed distance in texels.
    grain = source @ np.array([.20, .39, .41])
    grain = np.pad(grain, pad, mode="symmetric")[neighbours]
    rgba = np.stack((grain, phase[owner], radius[owner], 128 + inner - outer[region]), axis=-1)
    packed = Image.fromarray(np.uint8(np.clip(np.rint(rgba), 0, 255)))
    packed.save(terrain / "crisol-basalt-blocks.webp", lossless=True, method=6)
    print(f"Baked {count} basalt blocks at {packed.width} x {packed.height}")


if __name__ == "__main__":
    bake()
