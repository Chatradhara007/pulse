"""Send an analysis to PULSE (Supabase) so the match page can show it.

    set SUPABASE_URL=https://<project>.supabase.co
    set SUPABASE_SERVICE_ROLE_KEY=<service role key>      (keep it secret: never put it in the website)
    python -m pulse_vision.upload work/analysis/analysis.json --match-id <PULSE match id> [--video-url https://...]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("analysis", help="analysis.json from pulse_vision.analyze")
    ap.add_argument("--match-id", required=True)
    ap.add_argument("--video-url", default=None, help="https link to the match video (YouTube, R2, ...)")
    a = ap.parse_args(argv)

    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.")
    analysis = json.loads(Path(a.analysis).read_text())
    analysis.setdefault("match_id", a.match_id)
    body = json.dumps({"p_match": a.match_id, "p_analysis": analysis, "p_video_url": a.video_url}).encode()
    req = urllib.request.Request(f"{url.rstrip('/')}/rest/v1/rpc/upload_match_analysis", data=body, method="POST",
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"PULSE refused it ({e.code}): {e.read().decode(errors='replace')}")
    print(f"Uploaded analysis for match {a.match_id}.")


if __name__ == "__main__":
    main()
