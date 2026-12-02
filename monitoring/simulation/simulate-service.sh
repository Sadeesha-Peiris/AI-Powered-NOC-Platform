#!/bin/bash

PORT=18081
PID_FILE="$HOME/noc-simulation/server.pid"

case "$1" in
    start|recover)
        if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
            echo "Service already running"
        else
            nohup python3 -m http.server "$PORT" \
                --bind 127.0.0.1 \
                --directory "$HOME/noc-simulation" \
                > "$HOME/noc-simulation/server.log" 2>&1 &
            echo $! > "$PID_FILE"
            echo "Test service started on port $PORT"
        fi
        ;;

    fail|stop)
        if [ -f "$PID_FILE" ]; then
            kill "$(cat "$PID_FILE")" 2>/dev/null
            rm -f "$PID_FILE"
            echo "Test service stopped"
        else
            echo "Service already stopped"
        fi
        ;;

    status)
        if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
            echo "Service running"
        else
            echo "Service stopped"
        fi
        ;;

    *)
        echo "Usage: $0 {start|fail|recover|stop|status}"
        ;;
esac
