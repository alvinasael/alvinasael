#!/usr/bin/env bash
# Inicia Timeline Studio en http://localhost:8765 y abre el navegador.
cd "$(dirname "$0")"
PORT="${PORT:-8765}"
URL="http://localhost:$PORT/index.html"
( sleep 1; (command -v xdg-open >/dev/null && xdg-open "$URL") || (command -v open >/dev/null && open "$URL") ) >/dev/null 2>&1 &
echo "Timeline Studio en $URL  (Ctrl+C para detener)"
if command -v python3 >/dev/null; then python3 -m http.server "$PORT" --bind 127.0.0.1
else python -m http.server "$PORT" --bind 127.0.0.1; fi
