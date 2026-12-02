# Vendored engine (do not edit)

This folder is a verbatim copy of `engine/` from the owner's game Ukiyo Duels at
commit `06c398c`. It is pure, seeded TypeScript (no DOM, no I/O) and holds the
balanced Tournament numbers the daily port relies on.

Do not edit these files. Anything Reddit-specific (the daily seed, the rival,
scoring, tuning knobs) lives one level up in `src/shared/daily/`. If the engine
ever needs updating, re-copy it from the source repo and record the new commit
here.
