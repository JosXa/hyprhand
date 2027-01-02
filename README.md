# hyprhand

[![Project type: Houseplant](https://img.shields.io/badge/%F0%9F%AA%B4%20Houseplant%20-x?style=flat&label=Project%20type&color=1E1E1D)](https://www.hannahilea.com/blog/houseplant-programming)

Give your coding agent hands on your [Hyprland](https://hyprland.org) desktop. It can open apps, click through them, type, drag and check its own work, while you watch its own cursor move around next to yours.

![Two agents work in parallel: one computes 12 × 34 × 25 in KCalc, the other paints "HI!" and types "hyprhand" in Pinta](docs/demo.gif)

## What it feels like

- **Every agent gets its own cursor.** Follow the colored trail when an agent points something out. When it moves your mouse, the colored cursor follows the same path. A double click makes two ripples. A ring shows when the agent holds a button during a drag.
- **An agent can point out a control while you use it.** Arrows, outlines and notes let clicks through. Labels move to make room for each other. A guide attached to a control follows it as you scroll.
- **You keep your mouse.** Most clicks and text go through the accessibility tree, so background windows get used without stealing your pointer or focus. For physical clicks, hyprhand checks the target again after moving the pointer and normally returns the pointer afterward. During keyboard typing, it watches for focus changes and stops if another window or a launcher takes focus.
- **Agents describe what they want.** "Click the Send button" goes to [TypeSafe Jev](https://docs.typesafe.ai), a fast decision model. Jev picks the matching control in about 0.2 s, or finds it on a screenshot when an app has no accessibility. Jev also answers yes/no questions about the screen and can drive short step sequences on its own. Your main agent spends its tokens on thinking instead of squinting at screenshots.
- **It records itself.** `hyprhand record` captures the screen, cursors included, which is how the demo above was made.
- **It speaks MCP.** Any MCP client can use it, and it ships an agent skill for harnesses that load skills.

## Install

hyprhand is [houseplant software](https://www.hannahilea.com/blog/houseplant-programming) 🪴: "tiny software just for yourself", as Hannah Robertson puts it. It grows on my desktop (CachyOS, Hyprland, three monitors), and I tend it when a leaf wilts or it outgrows its pot. Cuttings are welcome: take one and let your agent repot it on your machine. From then on, it's yours to water. Pull requests may or may not take root. Happy growing!

<!-- Release build in .github/workflows/ci.yml -->
```bash
git clone git@github.com:JosXa/hyprhand.git ~/hyprhand
cd ~/hyprhand
blood pkg fetch
blood build --frozen --release -o bin/hyprhand
ln -s ~/hyprhand/bin/hyprhand ~/.local/bin/hyprhand
```

It is written in [Blood](https://github.com/anomalyco/blood), a young language that still changes, and builds into one binary. Install Blood first; it needs Clang 16 or newer. The binary runs a few desktop tools. On Arch:

```bash
sudo pacman -S clang grim ydotool wtype wlrctl wf-recorder at-spi2-core gtk3 fontconfig
systemctl --user enable --now ydotool
```

**TypeSafe Jev is optional.** Only these commands and flags need an API key:

- `hyprhand find "the Send button"` locates a control by description. Use `hyprhand click --find "the Send button"` to click it in one step.
- `hyprhand check "the upload is complete"` checks the window once. `hyprhand wait-for "the upload is complete"` repeats the check until it passes or times out.
- `hyprhand do "Open Settings, then select Appearance"` follows a sequence of instructions in one window.

To use Jev, [create an API key](https://console.typesafe.ai/keys) and export it as `TYPESAFE_API_KEY`.

Check the setup:

```bash
hyprhand doctor
```

### Hook up your agent

Link the skill into your agent's skill folder, for example for OpenCode or Claude Code:

```bash
ln -s ~/hyprhand/skills/hyprhand-computer-use ~/.config/opencode/skill/
ln -s ~/hyprhand/skills/hyprhand-computer-use ~/.claude/skills/
```

Or register it as an MCP server:

```json
{ "command": "hyprhand", "args": ["mcp"] }
```

The skill teaches the agent the rest. If you want to look yourself, run `hyprhand help`.

## Point something out

<!-- CLI options in src/cli/table.blood and guide lifetime in src/cursors/guide.blood -->
Run `hyprhand --agent finn observe --interactive` and pick a control from the list. If the slider is `e10`, these commands show a numbered arrow, replace it with a note, check its position, then clear it:

```bash
hyprhand --agent finn guide e10 --id sun --step 2 --label "Sun size"
hyprhand --agent finn guide e10 --id sun --style note --label "Radius in pixels"
hyprhand --agent finn guide --list
hyprhand --agent finn guide --clear --id sun
```

`guide --list` returns the current agent's guides, including hidden ones. Add `--id sun` to select one. The MCP `guide` tool accepts `{"agent":"finn","list":true}`. Each entry gives the target and label bounds in logical desktop coordinates, the tracking mode and the milliseconds left. Expired guides drop out of the list.

`visibility` is `presented` when Wayland confirms a frame with the guide, `hidden` when Hyprhand suppresses it, or `unknown` when the evidence is incomplete. Check `reason` and `frame` together. For example, `windowOverlap` means another window could cover the target even if the compositor presented the arrow. A confirmed frame cannot tell you whether the user saw it or a desktop layer obscured it.

Guides fade after six seconds by default. Set `--seconds` to a value from 0.5 to 60. Use `--style outline` to highlight a control, or `guide --clear` to remove all of that agent's guides. Screenshots omit the overlay. Recordings include it.

## Move the pointer

<!-- Motion presets in src/input/path.blood and src/cli/table.blood -->
`move --physical`, physical clicks and drags use `natural` motion by default. The pointer accelerates, follows a slightly different curve each time and slows as it reaches the target. Hyprhand checks the destination again before pressing. If you move the mouse during travel, Hyprhand stops. During a drag it also releases the button, so check where the item landed before retrying.

```bash
hyprhand move 425,236 --physical --motion quick
hyprhand click 1324,408 --physical --motion instant
hyprhand drag --from 534,368 --to 967,376 --motion straight --duration 800
```

Choose `quick` for a faster, shallower curve, `straight` for drawing lines or dragging a slider at constant speed, or `instant` to skip travel for one call. The same choice works in MCP, for example `{"target":"425,236","physical":true,"motion":"instant"}` for `move`. The next call uses the default again. `--duration` controls the held part of a drag in milliseconds. `instant` ignores it.

`move` alone points with the agent cursor. Accessibility clicks leave the physical pointer alone. Set `HYPRHAND_REDUCED_MOTION=1` to skip trails and make default moves instant. Drags then follow a straight path.

## Good to know

- Electron apps such as Discord, Slack and VS Code hide their accessibility tree unless started with `--force-renderer-accessibility`. Without it, hyprhand finds things on screenshots, which works but takes longer.
- hyprhand finds the Hyprland session by itself, so it also works from services, SSH and agent harnesses that have no desktop environment.

## Working on it

<!-- Toolchain in package.blood and checks in .github/workflows/ci.yml -->
The project pins Blood 0.0.26. Run the compiler checks and tests without a desktop:

```bash
blood pkg fetch
blood check --frozen
blood test --frozen
```

The [input tests](src/act/interference.test.blood) change the window, focus or pointer between motion and the press. They also check that the marker and the click agree when an app reports physical pixels on a scaled display. Another app can still change the target after the last check.

The [recovery tests](src/input/crash.test.blood) interrupt a drag and a key chord, then interrupt recovery a second time. They check that the next run can release held input and restore hover focus. The [overlay model](src/cursors/overlay.model.test.blood) checks two clients sharing two buffers. It assumes the compositor eventually releases buffers and the overlay gets time to repaint.

## Credits

hyprhand started from [omarchy-control](https://github.com/IgorWarzocha/omarchy-control) by Igor Warzocha. The idea of one cursor per agent comes from Vercel Labs' [agent-desktop](https://github.com/vercel-labs/agent-desktop), and the Jev decision design from [typesafe-computer-use](https://github.com/awlevin/typesafe-computer-use).

## License

MIT
