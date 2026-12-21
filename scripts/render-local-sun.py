"""Track one yellow prop with OpenCV and render a local sunshine handoff."""

import argparse
from importlib import import_module
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import cv2
import numpy as np
compositor = import_module("composite-tracked-sun")
FPS = compositor.FPS

WIDTH, HEIGHT = 480, 852
SAMPLE_WIDTH, SAMPLE_HEIGHT = 160, 284
MIN_TRACKED = 12
MAX_GAP = 5


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-nostdin", *map(str, args)], check=True)


def observations(source):
    video = cv2.VideoCapture(str(source))
    frames = []
    occupancy = np.zeros((SAMPLE_HEIGHT, SAMPLE_WIDTH), np.float32)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    try:
        while True:
            ok, frame = video.read()
            if not ok:
                break
            small = cv2.resize(frame, (SAMPLE_WIDTH, SAMPLE_HEIGHT), interpolation=cv2.INTER_AREA)
            hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
            yellow = cv2.inRange(hsv, (15, 109, 116), (47, 255, 255))
            yellow = cv2.morphologyEx(yellow, cv2.MORPH_CLOSE, kernel)
            occupancy += cv2.dilate(yellow, kernel) > 0
            count, _, stats, centers = cv2.connectedComponentsWithStats(yellow)
            candidates = []
            for index in range(1, count):
                _, _, w, h, area = stats[index]
                if not 5 <= area <= 1800 or max(w, h) > min(w, h) * 4:
                    continue
                x, y = centers[index]
                saturation = hsv[round(y), round(x), 1] / 255
                candidates.append((np.array([x, y]), area, max(w, h), saturation))
            frames.append(candidates)
    finally:
        video.release()
    return frames, occupancy / max(1, len(frames))


def track_prop(candidates_per_frame, occupancy):
    track = []
    velocity = np.zeros(2)
    last = None
    for index, candidates in enumerate(candidates_per_frame):
        candidates = [point for point in candidates if occupancy[round(point[0][1]), round(point[0][0])] < .68]
        if last is not None and index - last[0] > MAX_GAP + 1:
            last = None
        if last is None:
            velocity[:] = 0
            # Favor the left on entry without excluding an already-held prop.
            pick = max(candidates, key=lambda point: np.log(point[1]) + point[3] - point[0][0] / 140,
                       default=None)
        else:
            seen, previous, previous_area = last
            elapsed = index - seen
            predicted = previous + velocity * min(elapsed, 3)
            ranked = []
            for position, area, span, saturation in candidates:
                distance = np.linalg.norm(position - predicted)
                if distance <= 14 + 6 * elapsed:
                    cost = distance + 4 * abs(np.log(area / previous_area)) - 3 * saturation
                    ranked.append((cost, position, area, span))
            best = min(ranked, key=lambda item: item[0], default=None)
            pick = (best[1], best[2], best[3], 0) if best is not None else None
        if pick is None:
            track.append(None)
            continue
        position, area, span, _ = pick
        if last is not None:
            seen, previous, _ = last
            speed = (position - previous) / (index - seen)
            velocity = .45 * velocity + .55 * np.clip(speed, -45, 45)
            for missing in range(seen + 1, index):
                mix = (missing - seen) / (index - seen)
                track[missing] = track[seen] * (1 - mix) + np.r_[position, span] * mix
        last = (index, position, area)
        track.append(np.r_[position, span])
    return track


def render(source, directory):
    cv2.setNumThreads(2)
    reference = cv2.imread(str(Path(__file__).resolve().parents[1] / "server/sun-reference.png"))
    if reference is None:
        raise RuntimeError("Sun texture is missing")
    with TemporaryDirectory(dir=directory) as work:
        normalized = Path(work) / "normalized.mp4"
        silent = Path(work) / "composite.mp4"
        ffmpeg("-protocol_whitelist", "file,pipe", "-i", source, "-t", "15", "-map", "0:v:0", "-map", "0:a:0?",
               "-vf", f"fps={FPS},scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
               f"pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2,setsar=1", "-threads", "2", "-filter_threads", "2",
               "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", normalized)
        candidates, occupancy = observations(normalized)
        track = track_prop(candidates, occupancy)
        followed = sum(point is not None for point in track)
        if followed < max(MIN_TRACKED, len(track) * .12):
            raise ValueError("Could not track the yellow prop consistently. Try a bright yellow ball.")
        video = cv2.VideoCapture(str(normalized))
        writer = compositor.video_writer(silent, WIDTH, HEIGHT)
        radius = WIDTH * .032
        count = 0
        try:
            for index, point in enumerate(track):
                ok, frame = video.read()
                if not ok:
                    break
                if point is not None:
                    p0 = track[index-1] if index and track[index-1] is not None else point
                    p1 = track[index+1] if index + 1 < len(track) and track[index+1] is not None else point
                    x, y, span = (.16*p0 + .68*point + .16*p1) * 3
                    radius = .65*radius + .35*np.clip(span*.58 + 3, WIDTH*.024, WIDTH*.052)
                    compositor.composite(frame, reference, x, y, radius)
                writer.stdin.write(frame.tobytes())
                count += 1
        finally:
            video.release()
            writer.stdin.close()
            if writer.wait():
                raise RuntimeError("The preview video could not be encoded")
        if count < 2:
            raise RuntimeError("The recording could not be read")
        ffmpeg("-i", silent, "-i", normalized, "-map", "0:v:0", "-map", "1:a:0?", "-c", "copy",
               "-movflags", "+faststart", directory / "sunshine.mp4")
        poster_at = next(i for i, point in enumerate(track) if point is not None) / FPS
        ffmpeg("-ss", poster_at, "-i", directory / "sunshine.mp4", "-frames:v", "1",
               "-q:v", "3", directory / "sunshine.jpg")
    return {"duration": count / FPS, "trackedFrames": followed, "frames": count}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(render(args.source, args.directory)))
    except ValueError as error:
        parser.exit(2, str(error) + "\n")
