#!/bin/sh
cd "$(dirname "$0")" || exit 1
# Server sudah jalan: cukup buka halamannya.
curl -sf -o /dev/null http://127.0.0.1:8765 && exec open http://127.0.0.1:8765
(sleep 1; open http://127.0.0.1:8765) &
exec python3 server.py
