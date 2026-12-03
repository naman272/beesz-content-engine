"""Reaction Reel: reaction clip + hook -> text scenes over zooming backgrounds -> CTA card, with music."""
import random
import subprocess
from pathlib import Path

from engine import assets
from engine.render import overlays, site

FPS = 30


HOOK_CLIP_MAX = 6.0  # an uploaded hook clip plays to its end (it was cut to end on the tease), up to this long


def durations(post: dict, clip_seconds: float, hook_clip: bool = False) -> list[float]:
    hook = min(clip_seconds, max(2.8, min(3.6, 1.6 + 0.04 * len(post["hook"]))))
    if hook_clip:  # an uploaded hook clip plays to its end (with its sound)
        hook = min(clip_seconds, HOOK_CLIP_MAX)
    points = [min(4.0, 2.0 + 0.045 * len(p["text"])) for p in post["points"]]
    return [hook, *points, 2.6]


def subtitles(video: Path, start: float, end: float, words_per_line: int = 4) -> list[tuple[str, float, float]]:
    """What the person says in [start, end], as short subtitle lines with times relative to start (local Whisper)."""
    import numpy as np
    from engine.competitors import _whisper
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{start:.2f}", "-t", f"{end - start:.2f}", "-i", str(video),
                          "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
    if not pcm:
        return []
    audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0
    segments, _ = _whisper().transcribe(audio, word_timestamps=True, vad_filter=True)
    words = [w for seg in segments for w in (seg.words or [])]
    lines, cur = [], []
    for i, w in enumerate(words):
        cur.append(w)
        gap = words[i + 1].start - w.end if i + 1 < len(words) else 9
        if len(cur) >= words_per_line or gap > 0.45 or w.word.strip()[-1:] in ".?!,":
            lines.append(cur)
            cur = []
    if cur:
        lines.append(cur)
    out = []
    for i, ln in enumerate(lines):
        t1 = lines[i + 1][0].start if i + 1 < len(lines) else ln[-1].end + 0.3
        out.append((" ".join(w.word.strip() for w in ln), ln[0].start, min(t1, end - start)))
    return out


def _has_audio(video: Path) -> bool:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0",
                          str(video)], capture_output=True, text=True).stdout.strip()
    return bool(out)


def _is_wide(video: Path) -> bool:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                          "-of", "csv=p=0", str(video)], capture_output=True, text=True).stdout.strip().split(",")
    return len(out) == 2 and int(out[0]) / int(out[1]) > 0.7


FLASH_SECONDS = 3.0


def render_flash(post: dict, account: dict, clip: dict, music: Path, out: Path) -> Path:
    """~3-second loop: the reaction clip with the hook and 'details in caption'. Ends on the same face it starts
    on, so the loop is seamless and people replay it while reading the caption."""
    secs = min(FLASH_SECONDS, clip["seconds"])
    png = overlays.render([(overlays.flash_layer(post["hook"]), True)], account, out.parent / "layers")[0]
    music_start = random.uniform(0, 40)
    norm = "fps=30,format=yuv420p,setsar=1"
    f = (f"[0:v]scale=1080:1920,{norm}[r];[r][1:v]overlay=0:0:shortest=1,{norm}[v];"
         f"[2:a]atrim=0:{secs:.2f},afade=t=in:d=0.15,afade=t=out:st={secs - 0.3:.2f}:d=0.3[a]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", f"{secs:.2f}", "-i", str(assets.reaction_path(clip)),
                    "-loop", "1", "-t", f"{secs:.2f}", "-framerate", str(FPS), "-i", str(png),
                    "-ss", f"{music_start:.2f}", "-i", str(music), "-filter_complex", f,
                    "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
                    "-pix_fmt", "yuv420p", "-r", str(FPS), "-c:a", "aac", "-b:a", "128k", "-t", f"{secs:.2f}",
                    "-movflags", "+faststart", str(out)], check=True)
    return out


def render(post: dict, account: dict, clip: dict, backgrounds: list[dict], music: Path, out: Path,
           site_clip: Path | None = None, link: str | None = None, hook_clip: bool = False,
           person: dict | None = None) -> Path:
    """clip: the reaction face, or an uploaded hook clip (hook_clip=True: plays untouched to its end with its own
    sound; our hook line is never drawn over it, owner's call, it kills the anticipation and hides the video).
    person: a clip-stock entry (file, start, end, credit) played right after the hook with the person's voice,
    subtitles and a credit tag. backgrounds: one per point. site_clip/link: for promos, a screen capture of the
    site shown before the closing card, which points to the link in bio."""
    work = out.parent / "layers"
    total_points = len(post["points"])
    layers = [(overlays.hook_layer(post["hook"]), True)]
    layers += [(overlays.scene_layer(p["text"], i, total_points, account["handle"]), True)
               for i, p in enumerate(post["points"], 1)]
    layers.append((overlays.cta_layer(post["cta"], account["handle"], link), False))
    subs: list[tuple[str, float, float]] = []
    person_path = None
    if person:
        person_path = assets.path(person["file"])
        subs = subtitles(person_path, person["start"], person["end"])
        layers.append((overlays.credit_layer(f"clip: {person['credit']}" if person.get("credit") else "clip"), True))
        layers += [(overlays.subtitle_layer(t), True) for t, _, _ in subs]
    pngs = overlays.render(layers, account, work)
    point_pngs, cta_png = pngs[1:1 + total_points], pngs[1 + total_points]
    extra = pngs[2 + total_points:]

    secs = durations(post, clip["seconds"], hook_clip)
    person_secs = (person["end"] - person["start"]) if person else 0.0
    site_secs = site.SECONDS if site_clip else 0.0
    total = sum(secs) + person_secs + site_secs
    norm = "fps=30,format=yuv420p,setsar=1"
    cmd = ["ffmpeg", "-v", "error", "-y"]
    f: list[str] = []
    n = 0

    def add(*args: str) -> int:
        nonlocal n
        cmd.extend(args)
        n += 1
        return n - 1

    clip_secs = secs[0]
    opener = add("-t", f"{clip_secs:.2f}", "-i", str(assets.reaction_path(clip)))
    f.append(f"[{opener}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,{norm}[r]")
    if hook_clip:  # untouched, no hook line of ours
        f.append(f"[r]{norm}[s0]")
    else:
        hook_png = add("-loop", "1", "-t", f"{secs[0]:.2f}", "-framerate", str(FPS), "-i", str(pngs[0]))
        f.append(f"[r][{hook_png}:v]overlay=0:0:shortest=1,{norm}[s0]")
    scenes = ["[s0]"]

    if person:
        pin = add("-ss", f"{person['start']:.2f}", "-t", f"{person_secs:.2f}", "-i", str(person_path))
        if _is_wide(person_path):  # podcast-style landscape: full frame on a blurred fill
            f += [f"[{pin}:v]split[pa0][pb0]",
                  f"[pa0]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:3[pbg]",
                  f"[pb0]scale=1080:-2[pfg]", f"[pbg][pfg]overlay=0:(H-h)/2-120,{norm}[p0]"]
        else:
            f.append(f"[{pin}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,{norm}[p0]")
        cred = add("-loop", "1", "-t", f"{person_secs:.2f}", "-framerate", str(FPS), "-i", str(extra[0]))
        f.append(f"[p0][{cred}:v]overlay=0:0:shortest=1,{norm}[p1]")
        last = "p1"
        for k, ((_, t0, t1), png) in enumerate(zip(subs, extra[1:])):
            si = add("-loop", "1", "-t", f"{person_secs:.2f}", "-framerate", str(FPS), "-i", str(png))
            f.append(f"[{last}][{si}:v]overlay=0:0:shortest=1:enable='between(t,{t0:.2f},{t1:.2f})'[q{k}]")
            last = f"q{k}"
        f.append(f"[{last}]{norm}[person]")
        scenes.append("[person]")

    for k, (bg, png, d) in enumerate(zip(backgrounds, point_pngs, secs[1:-1])):
        bg_in = add("-i", str(assets.path(bg["file_v"])))
        txt_in = add("-loop", "1", "-t", f"{d:.2f}", "-framerate", str(FPS), "-i", str(png))
        frames = round(d * FPS)
        f.append(
            f"[{bg_in}:v]scale=1188:2112,zoompan=z='min(zoom+0.0009,1.12)':x='iw/2-(iw/zoom/2)'"
            f":y='ih/2-(ih/zoom/2)':d={frames}:s=1080x1920:fps={FPS},{norm}[b{k}]"
        )
        f.append(f"[b{k}][{txt_in}:v]overlay=0:0:shortest=1,{norm}[s{k + 1}]")
        scenes.append(f"[s{k + 1}]")
    cta_in = add("-loop", "1", "-t", f"{secs[-1]:.2f}", "-framerate", str(FPS), "-i", str(cta_png))
    music_start = random.uniform(0, max(0.0, 58 - total))
    music_in = add("-ss", f"{music_start:.2f}", "-i", str(music))
    if site_clip:
        site_in = add("-i", str(site_clip))
        f.append(f"[{site_in}:v]scale=1080:1920,{norm}[site]")
        scenes.append("[site]")
    f.append(f"[{cta_in}:v]scale=1080:1920,{norm}[cta]")
    scenes.append("[cta]")
    f.append("".join(scenes) + f"concat=n={len(scenes)}:v=1:a=0[v]")

    # Music under everything; quieter while the hook clip's own sound plays, almost off while the person talks
    h, p0, p1 = clip_secs, secs[0], secs[0] + person_secs
    hook_sound = hook_clip and clip.get("audio")
    expr = "1"
    person_audio = bool(person) and _has_audio(person_path)
    if person_audio:
        expr = f"if(between(t,{p0:.2f},{p1:.2f}),0.08,{expr})"
    if hook_sound:
        expr = f"if(lt(t,{h:.2f}),0.35,{expr})"
    f.append(f"[{music_in}:a]atrim=0:{total:.2f},asetpts=PTS-STARTPTS,volume='{expr}':eval=frame,"
             f"afade=t=in:d=0.3,afade=t=out:st={total - 1.2:.2f}:d=1.2[mus]")
    mix = ["[mus]"]
    if hook_sound:
        f.append(f"[{opener}:a]atrim=0:{h:.2f},asetpts=PTS-STARTPTS,afade=t=out:st={max(0, h - 0.3):.2f}:d=0.3,volume=0.9[ha]")
        mix.append("[ha]")
    if person and person_audio:
        f.append(f"[{pin}:a]asetpts=PTS-STARTPTS,aresample=44100,adelay={int(p0 * 1000)}:all=1,volume=1.1[pa]")
        mix.append("[pa]")
    if len(mix) > 1:
        f.append("".join(mix) + f"amix=inputs={len(mix)}:duration=first:normalize=0[a]")
    else:
        f.append("[mus]anull[a]")

    cmd += ["-filter_complex", ";".join(f), "-map", "[v]", "-map", "[a]",
            "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", str(FPS),
            "-c:a", "aac", "-b:a", "128k", "-t", f"{total:.2f}", "-movflags", "+faststart", str(out)]
    subprocess.run(cmd, check=True)
    return out
