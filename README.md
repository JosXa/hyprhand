# hyprhand

[![Project type: Houseplant](https://img.shields.io/badge/%F0%9F%AA%B4%20Houseplant%20-x?style=flat&label=Project%20type&color=1E1E1D)](https://www.hannahilea.com/blog/houseplant-programming)

Give your coding agent hands on your [Hyprland](https://hyprland.org) desktop. It can open apps, click through them, type, drag and check its own work, while you watch its own cursor move around next to yours.

![Two agents work in parallel: one computes 12 × 34 × 25 in KCalc, the other paints "HI!" and types "hyprhand" in Pinta](docs/demo.gif)

Two agents share the desktop in the demo, which runs at 1.6× speed. `calc` works out 12 × 34 × 25 in KCalc and confirms each result. `artist` picks colors in Pinta, paints, sets a font size in a dialog, types, and throws the picture away. Nobody gave them coordinates: each target came from a description like "the red color swatch".

## What it feels like

- **Every agent gets its own cursor.** Each one has a color and a name tag, ripples where it clicks, and fades out when its agent goes quiet. Several agents can work at once, and you can still tell who did what.
- **You keep your mouse.** Most clicks and text go through the accessibility tree, so background windows get used without stealing your pointer or focus. When real input is unavoidable, hyprhand borrows the pointer briefly, gives it back, and stops typing the moment focus moves.
- **Agents describe what they want.** "Click the Send button" goes to [TypeSafe Jev](https://docs.typesafe.ai), a fast decision model. Jev picks the matching control in about 0.2 s, or finds it on a screenshot when an app has no accessibility. Jev also answers yes/no questions about the screen and can drive short step sequences on its own. Your main agent spends its tokens on thinking instead of squinting at screenshots.
- **It records itself.** `hyprhand record` captures the screen, cursors included, which is how the demo above was made.
- **It speaks MCP.** Any MCP client can use it, and it ships an agent skill for harnesses that load skills.

## Install

hyprhand is [houseplant software](https://www.hannahilea.com/blog/houseplant-programming): it grows on my desktop (CachyOS, Hyprland, three monitors) and I tend it when a leaf wilts or it outgrows its pot. Take a cutting if it looks useful: pot it on your machine, let your agent reshape it to fit, and water it yourself. I won't be tending it there. You can send pull requests, but I may or may not merge them. Happy growing!

```bash
git clone https://github.com/JosXa/hyprhand.git ~/hyprhand
cd ~/hyprhand
blood build --release -o bin/hyprhand
ln -s ~/hyprhand/bin/hyprhand ~/.local/bin/hyprhand
```

It is written in [Blood](https://github.com/anomalyco/blood), a young language that still changes, and builds into one binary. Install Blood first; it needs Clang 16 or newer. The binary runs a few desktop tools. On Arch:

```bash
sudo pacman -S clang grim ydotool wtype wlrctl wf-recorder at-spi2-core gtk3 fontconfig
systemctl --user enable --now ydotool
```

For the Jev features, create a key at [console.typesafe.ai/keys](https://console.typesafe.ai/keys) and export it as `TYPESAFE_API_KEY`. Everything else works without it.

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

## Good to know

- Electron apps such as Discord, Slack and VS Code hide their accessibility tree unless started with `--force-renderer-accessibility`. Without it, hyprhand finds things on screenshots, which works but takes longer.
- hyprhand finds the Hyprland session by itself, so it also works from services, SSH and agent harnesses that have no desktop environment.

## Working on it

```bash
blood check
blood test
```

The tests need no desktop. They run against a fake compositor, clock, file system and keyboard, and the trickier parts are checked against small models: the cursor overlay's start, exit and hiding, and what happens to your pointer settings when hyprhand is killed halfway through a drag.

## Credits

hyprhand started from [omarchy-control](https://github.com/IgorWarzocha/omarchy-control) by Igor Warzocha. The idea of one cursor per agent comes from Vercel Labs' [agent-desktop](https://github.com/vercel-labs/agent-desktop), and the Jev decision design from [typesafe-computer-use](https://github.com/awlevin/typesafe-computer-use).

## License

MIT
