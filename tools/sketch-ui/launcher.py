"""Single-file distribution entry point for local jobs and the agent worker."""
import sys

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    if sys.argv[1:2] == ["agent"]:
        del sys.argv[1]
        from agent_runner import main
    else:
        from sketch_ui import main
    sys.exit(main())
