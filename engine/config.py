import os
import re
from pathlib import Path

import yaml
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")


def env(name: str, required: bool = True) -> str:
    value = os.environ.get(name, "").strip()
    if required and not value:
        raise RuntimeError(f"Missing {name} (set it in .env or GitHub secrets)")
    return value


def load_accounts() -> dict:
    with open(ROOT / "config" / "accounts.yaml") as f:
        return yaml.safe_load(f)


def ig_token(account_id: str) -> str:
    return env(f"IG_TOKEN_{account_id.upper()}")


_SECRET_PARAM = re.compile(r"((?:access|input)_token=)[^&\s'\")]+")


def scrub(text: str) -> str:
    """Error text without tokens: requests puts the full URL (with ?access_token=...) in its messages, and this
    repo's Actions logs are public."""
    return _SECRET_PARAM.sub(r"\1***", str(text))
