"""Key a green-screen clip into the silent, ping-pong hot-potato guide."""

import argparse
import math
import subprocess
from pathlib import Path

import cv2
import numpy as np

WIDTH, HEIGHT = 480, 420
BACKGROUND = np.array((28, 18, 27))  # BGR for the guide's #1b121c.
KEY = (0, 200, 0)
OUTPUT = Path("public/test-videos/instructions")
STEM = "hot-potato-shadows"


def fit_frame(source):
    height, width = source.shape[:2]
    # Bring the action closer while retaining the overhead tosses and visible feet.
    source = source[round(height * 0.09):round(height * 0.93),
                    round(width * 0.085):round(width * 0.915)]
    height, width = source.shape[:2]
    scale = min(WIDTH / width, (HEIGHT - 12) / height)
    frame = cv2.resize(source, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA)
    height, width = frame.shape[:2]
    y, x = (HEIGHT - height) // 2, (WIDTH - width) // 2
    canvas = np.full((HEIGHT, WIDTH, 3), KEY, dtype=np.uint8)
    canvas[y:y + height, x:x + width] = frame
    return canvas


def extract(frame):
    b, g, r = np.moveaxis(frame.astype(np.float32), -1, 0)
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    keyed = (g - np.maximum(b, r) > 19) & (hsv[:, :, 0] >= 38) & (hsv[:, :, 0] <= 85)
    silhouette = (~keyed).astype(np.uint8) * 255
    silhouette = cv2.medianBlur(silhouette, 5)
    warm = cv2.inRange(hsv, (3, 159, 150), (36, 255, 255))
    warm = cv2.morphologyEx(warm, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(warm, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    candidates = []
    for c in contours:
        area, perimeter = cv2.contourArea(c), cv2.arcLength(c, True)
        if not 10 <= area <= 330 or perimeter <= 0:
            continue
        (x, y), radius = cv2.minEnclosingCircle(c)
        roundness = area / max(1.0, math.pi * radius**2)
        if roundness >= 0.37:
            candidates.append((np.array([x, y]), radius, roundness))
    return silhouette, candidates


def track_ball(candidates_by_frame):
    observations = []
    previous = None
    velocity = np.zeros(2)
    misses = 0
    for candidates in candidates_by_frame:
        if previous is None or misses > 8:
            ranked = [(abs(radius - 7) - quality * 7, point, radius)
                      for point, radius, quality in candidates]
        else:
            predicted = previous + velocity * min(misses + 1, 3)
            ranked = [(np.linalg.norm(point - predicted) + abs(radius - 7) * 1.8 - quality * 5, point, radius)
                      for point, radius, quality in candidates
                      if np.linalg.norm(point - previous) < 35 + misses * 10]
        if not ranked:
            misses += 1
            observations.append(None)
            continue
        _, point, radius = min(ranked, key=lambda row: row[0])
        if previous is not None and misses < 5:
            velocity = 0.55 * velocity + 0.45 * (point - previous) / (misses + 1)
        else:
            velocity = np.zeros(2)
        previous, misses = point, 0
        observations.append((point, radius))
    for index in range(len(observations)):
        if observations[index] is not None:
            continue
        left = next((i for i in range(index - 1, max(-1, index - 6), -1) if observations[i] is not None), None)
        right = next((i for i in range(index + 1, min(len(observations), index + 6)) if observations[i] is not None), None)
        if left is None or right is None or right - left > 5:
            continue
        t = (index - left) / (right - left)
        a, radius_a = observations[left]
        b, radius_b = observations[right]
        if np.linalg.norm(b - a) < 80:
            observations[index] = (a * (1 - t) + b * t, radius_a * (1 - t) + radius_b * t)
    result = observations.copy()
    for index in range(1, len(observations) - 1):
        a, b, c = observations[index - 1:index + 2]
        if a is not None and b is not None and c is not None:
            result[index] = (a[0] * 0.12 + b[0] * 0.76 + c[0] * 0.12, b[1])
    return result


def draw_shadows(matte, prop):
    _, labels, stats, _ = cv2.connectedComponentsWithStats(matte, connectivity=8)
    areas = stats[:, cv2.CC_STAT_AREA]
    people = areas >= 190
    people[0] = False
    if prop is not None:
        center, radius = prop
        x, y = np.round(center).astype(int)
        label = labels[y, x]
        if label and areas[label] <= 3 * math.pi * radius**2:
            people[label] = False
    edges = cv2.GaussianBlur(people[labels].astype(np.float32), (3, 3), 0)
    return np.rint(BACKGROUND * (1 - 0.5 * edges[..., None])).astype(np.uint8)


def draw_sun(frame, center):
    x, y = center
    radius = 9
    extent = 26
    left, right = max(0, int(x) - extent), min(WIDTH, int(x) + extent + 1)
    top, bottom = max(0, int(y) - extent), min(HEIGHT, int(y) + extent + 1)
    xx, yy = np.meshgrid(np.arange(left, right) - x, np.arange(top, bottom) - y)
    distance = np.hypot(xx, yy)
    glow = np.clip(1 - distance / extent, 0, 1)**2 * 0.66
    patch = frame[top:bottom, left:right].astype(float)
    patch = patch * (1 - glow[..., None]) + np.array([36, 143, 255]) * glow[..., None]
    alpha = np.clip(radius + 0.5 - distance, 0, 1)
    warmth = 0.57 + 0.22 * np.sin(xx * 0.72 + yy * 0.37) + 0.12 * np.sin(yy * 0.82)
    disk = np.stack((43 + 55 * warmth, 135 + 80 * warmth, np.full_like(distance, 255)), axis=-1)
    frame[top:bottom, left:right] = np.clip(patch * (1 - alpha[..., None]) + disk * alpha[..., None], 0, 255)


def render(source):
    clip = cv2.VideoCapture(str(source))
    fps = clip.get(cv2.CAP_PROP_FPS)
    mattes, candidates = [], []
    while True:
        ok, frame = clip.read()
        if not ok:
            break
        matte, frame_candidates = extract(fit_frame(frame))
        mattes.append(matte)
        candidates.append(frame_candidates)
    clip.release()
    if not mattes or not fps:
        raise ValueError(f"Could not read {source}")
    ball = track_ball(candidates)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    video = OUTPUT / f"{STEM}.mp4"
    process = subprocess.Popen([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24",
        "-video_size", f"{WIDTH}x{HEIGHT}", "-framerate", str(fps * 2), "-i", "-", "-an",
        "-c:v", "libx264", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video),
    ], stdin=subprocess.PIPE)
    # Reverse the sequence without repeating either turn-around frame.
    ping_pong = [*range(len(mattes)), *range(len(mattes) - 2, 0, -1)]
    with process.stdin as pipe:
        for frame_number, index in enumerate(ping_pong):
            prop = ball[index]
            frame = draw_shadows(mattes[index], prop)
            if prop is not None:
                draw_sun(frame, prop[0])
            if frame_number == len(mattes) // 3:
                cv2.imwrite(str(OUTPUT / f"{STEM}.jpg"), frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
            pipe.write(frame.tobytes())
    if process.wait() != 0:
        raise RuntimeError("FFmpeg could not encode the guide.")
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video), "-filter_complex",
        "fps=12,scale=384:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer",
        "-loop", "0", str(OUTPUT / f"{STEM}.gif"),
    ], check=True)
    print(f"Tracked the source prop in {sum(point is not None for point in ball)} of {len(ball)} frames.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="The green-screen game footage")
    render(parser.parse_args().source)
