"""Render the silent guide animation with dots attached to a fixed outline mesh."""

import math
import subprocess
from pathlib import Path

import cv2
import numpy as np

WIDTH, HEIGHT, FPS, SECONDS = 480, 420, 30, 10
BACKGROUND = (28, 18, 27)  # BGR for the guide's #1b121c
INK = (214, 215, 250)
OUTPUT = Path("public/test-videos/instructions")
STEM = "hot-potato-dots"

# A closed figure in local coordinates, measured from the feet.
BODY = [
    (0, -232), (15, -227), (21, -213), (19, -194), (12, -183),
    (23, -177), (31, -166), (30, -140), (26, -109), (30, -88),
    (26, -63), (24, -28), (25, -10), (34, -4), (28, 0),
    (15, 0), (11, -13), (7, -49), (0, -72), (-7, -49),
    (-11, -13), (-15, 0), (-28, 0), (-34, -4), (-25, -10),
    (-24, -28), (-26, -63), (-30, -88), (-26, -109), (-30, -140),
    (-31, -166), (-23, -177), (-12, -183), (-19, -194),
    (-21, -213), (-15, -227),
]
CAST = [(66, 345, 1.02), (172, 348, 0.77), (281, 348, 0.85), (405, 345, 1.08)]
HAND_OFFSETS = [23, 3, -3, -23]
ORDER = [0, 1, 2, 3, 2, 1, 0]
BEATS = [0, 1.65, 3.26, 5.02, 6.65, 8.38, SECONDS]
ARCS = [55, 49, 62, 59, 49, 57]


def outline_dots():
    control = np.array(BODY, dtype=float)
    samples = []
    for index, point in enumerate(control):
        a, c, d = (control[(index + step) % len(control)] for step in (-1, 1, 2))
        for t in np.arange(0, 1, 0.08):
            samples.append(0.5 * (
                2 * point + (-a + c) * t
                + (2 * a - 5 * point + 4 * c - d) * t**2
                + (-a + 3 * point - 3 * c + d) * t**3
            ))
    samples = np.array(samples + [samples[0]])
    lengths = np.r_[0, np.cumsum(np.linalg.norm(np.diff(samples, axis=0), axis=1))]
    along = np.linspace(0, lengths[-1], round(lengths[-1] / 6.1), endpoint=False)
    return np.column_stack([np.interp(along, lengths, axis) for axis in samples.T])


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def handoff(time, people):
    beat = next(i for i in range(len(ARCS)) if time < BEATS[i + 1])
    phase = (time - BEATS[beat]) / (BEATS[beat + 1] - BEATS[beat])
    travel = ease((phase - 0.13) / 0.72)
    a, b = ORDER[beat:beat + 2]
    x1, y1, s1, bob1, lean1 = people[a]
    x2, y2, s2, bob2, lean2 = people[b]
    start = np.array((x1 + lean1 * 0.6 + HAND_OFFSETS[a], y1 - 128 * s1 + 0.6 * bob1))
    end = np.array((x2 + lean2 * 0.6 + HAND_OFFSETS[b], y2 - 128 * s2 + 0.6 * bob2))
    orb = (1 - travel) * start + travel * end
    orb[1] -= 4 * ARCS[beat] * travel * (1 - travel)
    return orb, {a: 1 - ease(travel / 0.57), b: ease((travel - 0.43) / 0.57)}


def dot(frame, point, radius, ink=INK):
    cv2.circle(frame, tuple(np.round(np.asarray(point) * 16).astype(int)), round(radius * 16),
               ink, -1, cv2.LINE_AA, shift=4)


def draw_person(frame, dots, person, orb, focus, phase):
    x, y, scale, bob, lean = person
    weight = np.clip(-dots[:, 1] / 232, 0, 1)
    positions = dots * scale + (x, y) + np.column_stack((lean * weight, bob * weight))
    for point in positions:
        dot(frame, point, 1.65)
    # Fixed dot parameters follow the shoulders, elbows and wrists as the arms bend.
    for side in (-1, 1):
        shoulder = np.array((x + 23 * scale * side + lean * 0.72, y - 162 * scale + bob * 0.72))
        idle = np.array((x + 38 * scale * side + 3 * math.sin(phase), y - 107 * scale))
        palm = orb + np.array((8 * side, 7))
        reach = palm - shoulder
        palm = shoulder + reach * min(1, 69 * scale / max(1, np.linalg.norm(reach)))
        wrist = idle * (1 - focus) + palm * focus
        elbow = (shoulder + wrist) / 2 + (side * 12 * scale, 12 * scale)
        for t in np.linspace(0.055, 0.945, 11):
            center = (1 - t)**2 * shoulder + 2 * (1 - t) * t * elbow + t**2 * wrist
            tangent = 2 * ((1 - t) * (elbow - shoulder) + t * (wrist - elbow))
            normal = np.array((-tangent[1], tangent[0])) / max(1, np.linalg.norm(tangent))
            for edge in (-1, 1):
                dot(frame, center + edge * normal * (4.8 - 1.5 * t) * scale, 1.35)
        dot(frame, wrist, 1.8)


def draw_sun(frame, orb, time):
    x, y = orb
    radius = 24
    x1, x2, y1, y2 = int(x) - radius, int(x) + radius + 1, int(y) - radius, int(y) + radius + 1
    xx, yy = np.meshgrid(np.arange(x1, x2) - x, np.arange(y1, y2) - y)
    dist = np.hypot(xx, yy)
    glow = np.clip(1 - dist / radius, 0, 1)**2 * 0.59
    patch = frame[y1:y2, x1:x2].astype(float)
    patch = patch * (1 - glow[..., None]) + np.array([46, 146, 255]) * glow[..., None]
    edge = np.clip(9.5 - dist, 0, 1)
    surface = 0.5 + 0.22 * np.sin(xx * 0.83 + time * 2 + yy * 0.27) + 0.18 * np.sin(yy * 1.16 - xx * 0.32)
    disk = np.stack((43 + 48 * surface, 137 + 73 * surface, np.full_like(dist, 255)), axis=-1)
    frame[y1:y2, x1:x2] = np.clip(patch * (1 - edge[..., None]) + disk * edge[..., None], 0, 255)


def render():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    video = OUTPUT / f"{STEM}.mp4"
    process = subprocess.Popen([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24",
        "-video_size", f"{WIDTH}x{HEIGHT}", "-framerate", str(FPS), "-i", "-", "-an",
        "-c:v", "libx264", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video),
    ], stdin=subprocess.PIPE)
    dots = outline_dots()
    with process.stdin as pipe:
        for index in range(FPS * SECONDS):
            time = index / FPS
            frame = np.full((HEIGHT, WIDTH, 3), BACKGROUND, dtype=np.uint8)
            people = [(x, y, scale, 3.2 * math.sin(2 * math.pi * time + n),
                       4.5 * math.sin(2 * math.pi * time / 2.5 + n))
                      for n, (x, y, scale) in enumerate(CAST)]
            orb, handoff_factors = handoff(time, people)
            for n, person in enumerate(people):
                draw_person(frame, dots, person, orb, handoff_factors.get(n, 0), 2 * math.pi * time / 2.5 + n)
            draw_sun(frame, orb, time)
            if index == 38:
                cv2.imwrite(str(OUTPUT / f"{STEM}.jpg"), frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
            pipe.write(frame.tobytes())
    if process.wait() != 0:
        raise RuntimeError("FFmpeg could not encode the guide.")
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video), "-filter_complex",
        "fps=12,scale=384:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer",
        "-loop", "0", str(OUTPUT / f"{STEM}.gif"),
    ], check=True)


if __name__ == "__main__":
    render()
