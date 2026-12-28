"""Read pinned Agent status on stdin. Never echo raw status or key fragments."""
import json
import sys

try:
    status = json.load(sys.stdin)
    keys = status["forwarderStats"]["APIKeyStatus"]
    if not keys or any(value != "API Key valid" for value in keys.values()):
        sys.exit("Datadog API key validation pending or failed.")
    if not (status["otlp"]["otlpCollectorStatus"] == "Running"
            and status["apmStats"].get("pid") and status["logsStats"]["is_running"]):
        sys.exit("Datadog OTLP, APM or logs unavailable.")
except (ValueError, KeyError, TypeError, AttributeError):
    sys.exit("Incomplete Datadog Agent status.")
