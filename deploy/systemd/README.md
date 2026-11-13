# Running the real-time feed recorder

**The live forward test (protocol v1, section 9) needs San Francisco's real-time feed archived
every 10 minutes on a machine that stays on.** These user units do that with systemd.

1. Edit `vigilia-sf-recorder.service`: set `WorkingDirectory` to the repository and `ExecStart`
   to the path printed by `command -v uv`.
2. Install and start the timer:

   ```bash
   mkdir -p ~/.config/systemd/user
   cp deploy/systemd/vigilia-sf-recorder.* ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now vigilia-sf-recorder.timer
   ```

3. Check it: `systemctl --user list-timers vigilia-sf-recorder.timer`, and
   `uv run python -m vigilia.data.recorder --verify` for the hash chains.

A laptop that sleeps leaves gaps; `Persistent=true` runs one catch-up snapshot on wake. Gaps are
visible in the daily manifests and are reported with the live test's coverage (the protocol
requires at least 95% of hours).

To stop: `systemctl --user disable --now vigilia-sf-recorder.timer`.
