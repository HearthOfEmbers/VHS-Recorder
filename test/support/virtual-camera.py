"""Plays a moving picture into the OBS virtual camera on Windows, so the
installed app has something real to record. Runs until it is stopped."""

import numpy as np
import pyvirtualcam

WIDTH, HEIGHT = 720, 480

across = np.arange(WIDTH, dtype=np.uint16)
down = np.arange(HEIGHT, dtype=np.uint16)[:, None]

with pyvirtualcam.Camera(width=WIDTH, height=HEIGHT, fps=30, backend="obs") as camera:
    print(f"Sending to {camera.device}", flush=True)
    step = 0
    while True:
        frame = np.empty((HEIGHT, WIDTH, 3), np.uint8)
        frame[..., 0] = (across + step * 4) % 256
        frame[..., 1] = (down + step * 2) % 256
        frame[..., 2] = 90
        camera.send(frame)
        camera.sleep_until_next_frame()
        step += 1
