"""Create (or update) the DalloPay Pay Agent as an Agentverse Hosted Agent, upload agent/payagent.py and start it.

Needs an Agentverse API key from your own account (agentverse.ai -> profile -> API keys), read from the environment:

    AGENTVERSE_API_KEY=... python scripts/agentverse_hosted.py            # create + upload + start
    AGENTVERSE_API_KEY=... python scripts/agentverse_hosted.py agent1q...  # update an existing hosted agent

The key is never printed. Hosted agents run on Agentverse itself, so the agent stays online without this PC.
After it starts, open the agent in Agentverse, paste agent/AGENT_README.md into its README, and make it discoverable.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request

API = "https://agentverse.ai/v1/hosting/agents"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def call(method: str, url: str, key: str, body: dict | None = None) -> tuple[int, dict]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"Authorization": f"Bearer {key}", "content-type": "application/json", "user-agent": "dallopay-pay-agent-deploy/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw = err.read()
        try:
            return err.code, json.loads(raw)
        except ValueError:
            return err.code, {"raw": raw[:300].decode(errors="replace")}


def main() -> None:
    key = os.environ.get("AGENTVERSE_API_KEY", "").strip()
    if not key:
        raise SystemExit("Set AGENTVERSE_API_KEY (from your Agentverse account).")
    with open(os.path.join(ROOT, "agent", "payagent.py"), encoding="utf-8") as handle:
        code = handle.read()

    address = sys.argv[1] if len(sys.argv) > 1 else None
    if not address:
        status, body = call("POST", API, key, {"name": "DalloPay Pay Agent"})
        if status >= 300:
            raise SystemExit(f"create failed: HTTP {status} {body}")
        address = body.get("address")
        print(f"created hosted agent {address}")

    # Current API: `code` is a JSON-encoded list of files. Older docs used the bare source string; try both.
    files = json.dumps([{"language": "python", "name": "agent.py", "value": code}])
    status, body = call("PUT", f"{API}/{address}/code", key, {"code": files})
    if status >= 300:
        status, body = call("PUT", f"{API}/{address}/code", key, {"code": code})
    if status >= 300:
        raise SystemExit(f"code upload failed: HTTP {status} {body}")
    print("code uploaded")

    status, body = call("POST", f"{API}/{address}/start", key)
    if status >= 300 and status != 409:
        raise SystemExit(f"start failed: HTTP {status} {body}")
    time.sleep(8)
    status, body = call("GET", f"{API}/{address}", key)
    print(f"running: {body.get('running')} · profile: https://agentverse.ai/agents/details/{address}/profile")


if __name__ == "__main__":
    main()
