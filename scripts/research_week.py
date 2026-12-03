"""Weekly research: adds ~50 sourced, verified items to the knowledge bank before Sunday's plan.

Run: python -m scripts.research_week [--track money]
"""
import sys

from engine import activity, research, telegram


def main() -> None:
    tracks = research.TRACKS
    if "--track" in sys.argv:
        name = sys.argv[sys.argv.index("--track") + 1]
        tracks = {name: research.TRACKS[name]}
    result = research.run(tracks)
    msg = (f"🔎 Weekly research: {result['found']} items found, {result['verified']} verified and added to the "
           f"knowledge bank ({result['saved'] - result['verified']} failed verification). Cost ≈ ${result['cost']:.2f}")
    if result["errors"]:
        msg += "\n⚠️ " + "\n".join(result["errors"][:5])
    print(msg)
    telegram.send_message(msg)
    activity.log("research", msg, status="failed" if result["errors"] and not result["verified"] else "ok",
                 detail=result)


if __name__ == "__main__":
    main()
