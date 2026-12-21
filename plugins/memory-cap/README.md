# memory-cap

Stop one heavy job before it freezes your whole server. Off until you turn it on.

```
sudo 5dive plugin add memory-cap@5dive-plugins
sudo 5dive memory-cap on        # each agent may use up to 90% of the server's memory
5dive memory-cap status         # is it on, and what each running agent reads
sudo 5dive memory-cap off       # no cap again
```

- **What it does.** Each agent may use up to 90% of the server's memory, and up to 512 MB of swap. A tool that goes past that is stopped; the agent itself keeps running and can tell you.
- **Why.** Without a cap, one runaway job (a large video render, say) can fill memory and swap until the whole server stops answering for minutes. With it, only that job stops.
- **No restart.** `on` and `off` apply to running agents at once.
- **A job stopped for memory often?** The server needs more memory: app › Your server.
- **Removing the plugin does not turn the cap off.** Run `sudo 5dive memory-cap off` first.
- **`off` is remembered.** When an update re-runs this plugin's setup, a cap you turned off stays off. Only `memory-cap on` turns it back on.

Under the hood: one systemd drop-in for every agent seat, `/etc/systemd/system/5dive-agent@.service.d/50-memory-cap.conf` (`MemoryMax=90%`, `MemorySwapMax=512M`), then `systemctl daemon-reload`. A sandboxed seat's own, smaller limit still wins. Until 5dive 0.169.0 every agent had a 75% cap from the 5dive CLI; since DIVE-11084 the CLI sets none, and this plugin is how you opt in.
