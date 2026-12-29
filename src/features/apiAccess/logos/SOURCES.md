# Transparent provider icons

- 50 `*-transparent.png` assets are the unmodified monochrome `light` PNGs from `@lobehub/icons-static-png` **1.97.1**, https://github.com/lobehub/lobe-icons. The provider-to-filename mapping is in `providerTransparentLogoFiles.json`. MIT notice: `LOBE-ICONS-LICENSE`.
- `cherryin-transparent.svg` and `ocoolai-transparent.svg`: https://github.com/CherryHQ/cherry-studio/tree/main/packages/ui/icons/providers/light. CherryIN's decorative background rectangle was removed. The editable sources are retained and rendered to transparent 128px PNG. License: `CHERRY-STUDIO-LICENSE`.
- `dmxapi-transparent.png`: original transparent PNG from https://www.dmxapi.cn/logo.png, retrieved 2026-09-21. Brand artwork belongs to DMXAPI.
- `xyq-transparent.svg`: existing user-supplied reference vector (`xyq.svg`) with its decorative white circle removed; rendered to transparent PNG. Brand artwork belongs to its owner.
- `grsai.png`, `lanyun.png`, `ph8.png`: existing transparent PNGs from the user-supplied reference snapshot, retained without editing.
- `tokenflux-transparent.svg/png`: a generic server symbol, not the TokenFlux brand mark. No verified transparent brand asset was found. This avoids presenting an unrelated product's logo as TokenFlux.

All built-in icons use local PNG alpha masks with the canvas's foreground color. There are no remote icon requests or CSS avatar borders/backgrounds. Brand names and marks remain the property of their respective owners.
