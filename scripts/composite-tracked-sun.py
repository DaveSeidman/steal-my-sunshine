"""Replace a tracked yellow prop locally and export a timed mask for video models."""

import argparse
import json
from pathlib import Path
import subprocess

import cv2
import numpy as np

FPS = 24


def video_writer(path, width, height, pixel_format="bgr24"):
    return subprocess.Popen([
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", pixel_format,
        "-s", f"{width}x{height}", "-r", str(FPS), "-i", "pipe:0", "-an",
        "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(path),
    ], stdin=subprocess.PIPE)


def locate_prop(frame, point):
    height, width = frame.shape[:2]
    x, y = round(point["x"] * width), round(point["y"] * height)
    search = max(20, round(width * .062))
    left, top = max(0, x - search), max(0, y - search)
    right, bottom = min(width, x + search), min(height, y + search)
    region = frame[top:bottom, left:right]
    hsv = cv2.cvtColor(region, cv2.COLOR_BGR2HSV)
    yellow = cv2.inRange(hsv, (12, 135, 125), (38, 255, 255))
    yellow = cv2.morphologyEx(yellow, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    count, labels, stats, centers = cv2.connectedComponentsWithStats(yellow)
    candidates = []
    for index in range(1, count):
        area = stats[index, cv2.CC_STAT_AREA]
        cx, cy = centers[index] + (left, top)
        gap = np.hypot(cx - x, cy - y)
        if area >= 8 and gap < search * .62:
            candidates.append((area / (1 + .10 * gap), index, cx, cy))
    if not candidates:
        return None
    _, index, cx, cy = max(candidates)
    matte = np.zeros((height, width), np.uint8)
    matte[top:bottom, left:right] = 255 * (labels == index).astype(np.uint8)
    bounds = stats[index]
    span = max(bounds[cv2.CC_STAT_WIDTH], bounds[cv2.CC_STAT_HEIGHT])
    return cx, cy, span, matte


def composite(frame, reference, x, y, radius):
    height, width = frame.shape[:2]
    reach = radius * 5
    left, top = max(0, int(x - reach)), max(0, int(y - reach))
    right, bottom = min(width, int(x + reach + 1)), min(height, int(y + reach + 1))
    yy, xx = np.mgrid[top:bottom, left:right].astype(np.float32)
    dx, dy = (xx - x) / radius, (yy - y) / radius
    distance = np.hypot(dx, dy)
    # Keep the lighting and the modeled disk separate so the warm spill can fall off.
    region = frame[top:bottom, left:right].astype(np.float32) / 255
    halo = .38 * np.exp(-((distance - .95) / .54) ** 2)
    spill = .22 * np.exp(-(distance / 2.5) ** 2)
    light = (halo + spill)[..., None] * np.array([.24, .66, 1.0], dtype=np.float32)
    region += (1 - region) * light
    texture = cv2.remap(
        reference, np.float32(256 + dx * 173), np.float32(256 + dy * 173), cv2.INTER_LINEAR,
    )
    alpha = np.clip((1.06 - distance) / .11, 0, 1)[..., None]
    result = region * (1 - alpha) + (texture.astype(np.float32) / 255) * alpha
    frame[top:bottom, left:right] = np.uint8(np.clip(result * 255, 0, 255))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("track", type=Path)
    parser.add_argument("reference", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--clean-plate", type=Path)
    parser.add_argument("--start-frame", type=int, default=0)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)

    points = {
        round(point["time"] * FPS): point
        for point in json.loads(args.track.read_text())["detections"]
    }
    if not points:
        raise ValueError("No detected prop positions")
    reference = cv2.imread(str(args.reference))
    if reference is None:
        raise ValueError("Sun reference did not open")
    reference = cv2.resize(reference, (512, 512))
    source = cv2.VideoCapture(str(args.source))
    clean = cv2.VideoCapture(str(args.clean_plate)) if args.clean_plate else None
    width = int(source.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(source.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if not width or not height or abs(source.get(cv2.CAP_PROP_FPS) - FPS) > .01:
        raise ValueError("Expected a readable 24 fps source")
    if clean is not None and (not clean.isOpened() or abs(clean.get(cv2.CAP_PROP_FPS) - FPS) > .01):
        raise ValueError("Align the clean plate to the source and encode it at 24 fps before compositing")
    source.set(cv2.CAP_PROP_POS_FRAMES, args.start_frame)

    video = video_writer(args.output / "composite.mp4", width, height)
    mask = video_writer(args.output / "mask.mp4", width, height, "gray")
    index, edited, radius = args.start_frame, 0, width * .028
    try:
        while True:
            valid, frame = source.read()
            if not valid:
                break
            if clean:
                valid, cleaned = clean.read()
                if not valid:
                    break
                cleaned = cv2.resize(cleaned, (width, height))

            matte = np.zeros((height, width), np.uint8)
            point = points.get(index)
            prop = locate_prop(frame, point) if point else None
            if prop:
                cx, cy, span, prop_mask = prop
                target = np.clip(span * .52 + 3, width * .0215, width * .046)
                radius = max(target * .84, radius * .63 + target * .37)
                # The mask follows the actual silhouette with some space for the edit.
                edit_mask = cv2.dilate(prop_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)))
                cv2.circle(matte, (round(cx), round(cy)), round(radius + 6), 255, -1)
                matte = cv2.bitwise_or(matte, edit_mask)
                seam_mask = cv2.dilate(prop_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
                if clean:
                    # Restore only the mask area from the remote clean plate.
                    mix = (cv2.GaussianBlur(matte, (17, 17), 0) / 255)[..., None]
                    frame = np.uint8(frame * (1 - mix) + cleaned * mix)
                else:
                    frame = cv2.inpaint(frame, seam_mask, 3, cv2.INPAINT_TELEA)
                composite(frame, reference, cx, cy, radius)
                edited += 1
            video.stdin.write(frame.tobytes())
            mask.stdin.write(matte.tobytes())
            index += 1
    finally:
        source.release()
        if clean:
            clean.release()
        for writer in (video, mask):
            writer.stdin.close()
        errors = [writer.wait() for writer in (video, mask)]
        if any(errors):
            raise RuntimeError("FFmpeg could not encode the composite or mask")

    print(f"Composited {edited} of {index - args.start_frame} frames")


if __name__ == "__main__":
    main()
