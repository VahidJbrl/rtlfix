<div align="center">

# rtlfix

**Persian, Arabic and Hebrew that read right in your terminal AI agent.**

Claude Code, Qwen Code, Pi or any terminal program, in VS Code's integrated terminal<br>
and every other terminal that cannot draw right-to-left text.

[![CI](https://github.com/VahidJbrl/rtlfix/actions/workflows/ci.yml/badge.svg)](https://github.com/VahidJbrl/rtlfix/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 18+](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-brightgreen.svg)
![Linux, macOS, WSL and Windows](https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20WSL%20%7C%20Windows-lightgrey.svg)

<img src="docs/before-after.png" alt="The same Claude Code conversation in VS Code's terminal, without rtlfix (letters not joined, brackets flipped, everything on the left) and with rtlfix (joined letters, right-to-left layout, mirrored brackets, cursor where you type)" width="880">

</div>

## Quick start

```bash
npm install -g github:VahidJbrl/rtlfix
rtlfix claude
```

That's all, on Linux, macOS, WSL and Windows. Use `rtlfix qwen` for Qwen Code, `rtlfix pi` for Pi, or `rtlfix tui <program>` for any other terminal program.

Not sure whether your terminal needs it? Run `rtlfix demo`.

<div dir="rtl">

**به فارسی:** rtlfix متن فارسی، عربی و عبری را در ترمینال VS Code و ترمینال‌های مشابه درست نمایش می‌دهد: حروف به هم می‌چسبند، ترتیب کلمات درست می‌ماند، پرانتزها درست باز و بسته می‌شوند و متن از سمت راست شروع می‌شود. کافی است Claude Code، Qwen Code یا Pi را با دستور `rtlfix claude`، `rtlfix qwen` یا `rtlfix pi` اجرا کنید.

</div>

## What it fixes

| | Without rtlfix | With rtlfix |
|---|---|---|
| **Letters** | Drawn one by one, never joined | Joined, the way Persian and Arabic are written |
| **Word order** | Qwen Code, Pi and most programs: every word reads backwards | Correct, with English words, file names, numbers and code kept intact |
| **Brackets** | `(` and `)` point the wrong way | Mirrored where they belong to RTL text |
| **Alignment** | Everything hugs the left edge | Persian paragraphs start on the right; English stays on the left |
| **Typing** | The cursor sits at the wrong end of the line | The cursor is where the next letter goes, also inside an English word |

It works with Claude Code's classic renderer and with its fullscreen one (`/tui fullscreen`), with Qwen Code, and with Pi in its fullscreen and its regular mode.

<div align="center">
<img src="docs/typing.gif" alt="Typing a Persian sentence with an English file name, without and with rtlfix" width="760">
</div>

## Install

**With npm** (recommended; needs `git`)

```bash
npm install -g github:VahidJbrl/rtlfix
```

If npm reports a permission error, install into your home directory instead and make sure `~/.local/bin` is on your `PATH`:

```bash
npm install -g --prefix ~/.local github:VahidJbrl/rtlfix
```

Without `git`, install the release archive instead:

```bash
npm install -g https://github.com/VahidJbrl/rtlfix/archive/refs/tags/v1.5.3.tar.gz
```

**Without npm**

```bash
git clone https://github.com/VahidJbrl/rtlfix.git
cd rtlfix
node bin/rtlfix.cjs install
```

This puts rtlfix in `~/.local/share/rtlfix` and the `rtlfix` command in `~/.local/bin`. The command keeps working when you upgrade Node.js.

**Try it without installing**

```bash
npx github:VahidJbrl/rtlfix claude
```

**Requirements:** Node.js 18 or newer, and on Linux or WSL `script` from util-linux, which most distributions include. On macOS nothing else is needed, since rtlfix uses the `script` that comes with it. On Windows, Windows 10 version 1809 or newer; nothing else is needed. `rtlfix doctor` checks all of this. Claude Code's own installer does not need Node.js, but rtlfix does; older distributions ship an older Node.js than 18, so get a current one from [nodejs.org](https://nodejs.org) or with nvm.

**Update** by running the same install command again. **Uninstall** with `npm uninstall -g rtlfix` (add `--prefix ~/.local` if you installed it that way), or `rtlfix uninstall` if you installed it without npm. On Windows, install and uninstall with npm.

## Usage

| Command | What it does |
|---|---|
| `rtlfix claude [args...]` | Starts Claude Code with right-to-left text drawn correctly |
| `rtlfix qwen [args...]` | The same for Qwen Code |
| `rtlfix pi [args...]` | The same for Pi |
| `rtlfix tui <program> [args...]` | Any other terminal program, with its own arguments |
| `rtlfix add <program>` | Gives a program its own shortcut: after `rtlfix add mylauncher`, `rtlfix mylauncher` starts it. `rtlfix remove mylauncher` undoes it |
| `rtlfix demo` | Shows whether this terminal needs rtlfix |
| `rtlfix doctor` | Checks Node.js, what rtlfix needs on this system and which agents are installed |
| `rtlfix "text"` or `… \| rtlfix` | Prints text ready for this terminal, e.g. `qwen -p "سلام" \| rtlfix` |

To use it every time you open an agent in VS Code, add aliases to `~/.bashrc` (or `~/.zshrc`):

```bash
if [ "$TERM_PROGRAM" = "vscode" ]; then
  alias claude='rtlfix claude'
  alias qwen='rtlfix qwen'
  alias pi='rtlfix pi'
fi
```

On Windows, put the same in your PowerShell profile (`notepad $PROFILE`):

```powershell
if ($env:TERM_PROGRAM -eq 'vscode') {
  function claude { rtlfix claude @args }
  function qwen { rtlfix qwen @args }
  function pi { rtlfix pi @args }
}
```

If you start an agent through a script of your own, start that script with rtlfix, such as `rtlfix tui mylauncher`, or give it a shortcut with `rtlfix add mylauncher`. rtlfix recognizes Pi by the title it gives its window, so it does not need to know the name of the script.

The aliases are safe in scripts and pipes: when its output is not a terminal, rtlfix simply runs the program unchanged. Inside an rtlfix session, a nested `rtlfix` runs the program directly too.

On Windows, VS Code names each terminal tab. A Claude Code tab shows the title Claude Code gives its window; a tab running another program through rtlfix shows that program's name followed by `(rtlfix)`, such as `qwen (rtlfix)`. To have every tab show the title its program sets, such as the title Qwen Code gives a chat, set `"terminal.integrated.tabs.title": "${sequence}"` in VS Code's settings.

rtlfix passes window titles through as the program sets them, on every platform, with one change: a title that reads right to left, such as a Persian conversation name, is marked as right-to-left text with two invisible characters, so VS Code and other terminals that lay out tab titles left to right show it in order. A status mark in front of the title, such as Claude Code's `✳`, stays in front.

Piped text is handled line by line as it arrives: each line takes its own direction, colours stay on the words they belong to, and lines without right-to-left letters pass through byte for byte. On a terminal, right-to-left lines are aligned to the right; `--width <n>` wraps and aligns to n columns instead.

## How it works

```
keyboard ─────────────────────────────────►  claude / qwen / pi
screen   ◄──────  rtlfix  ◄───────────────────────┘
```

- The agent runs in its own pseudo-terminal. Your keystrokes, mouse and paste reach it unchanged, apart from the shortcuts in the next two points and two exceptions on right-to-left lines: while the cursor is in right-to-left text, the left and right arrow keys swap, so the cursor moves the way the line is drawn, and mouse clicks and selections point at the character drawn under the pointer; a click past the end of the text puts the cursor at its end. In a list of choices, such as the questions Claude Code asks, the arrow keys keep their meaning, so they still switch between the questions.
- Shortcuts such as `Ctrl+C` work in every keyboard language. While the keyboard is set to Persian, Arabic or Hebrew, VS Code reports only the letter of that layout. rtlfix adds the key it is on, or puts that key in its place for a program that cannot be told both, such as Qwen Code.
- On Windows, `Ctrl+V` pastes even when the terminal sends only the key. VS Code pastes into a terminal itself, except where it sees a PowerShell prompt, and it keeps one note of this for all its terminals. So when PowerShell shows its prompt again in another terminal, `Ctrl+V` in Claude Code sends only the key, and Claude Code does nothing with it. rtlfix then reads the clipboard and pastes the text; for a copied picture it presses Claude Code's own `Alt+V`. It reads the clipboard only when you press `Ctrl+V`, and only for Claude Code, Qwen Code, Pi and the programs you added with `rtlfix add`.
- rtlfix keeps a model of the screen that follows xterm.js, the terminal inside VS Code, including its character widths, wrapping, scrolling, scroll regions, the alternate screen, tab stops, line-drawing characters and hyperlinks. It asks the terminal where the cursor is when it starts, so it also works when the agent starts halfway down the screen.
- Lines without right-to-left text reach your terminal unchanged, unless they belong to a Persian list or paragraph, as described below.
- Lines that contain Persian, Arabic or Hebrew are redrawn: the [Unicode Bidirectional Algorithm](https://www.unicode.org/reports/tr9/) puts them in visual order, letters are replaced by their joined forms and drawn upright, brackets are mirrored, the paragraph is aligned to the right, and the cursor is placed at the visual insertion point. A line that is mostly Persian reads right to left even when it starts with an English word; English sentences and code keep their direction. A number in Latin digits keeps the form it is written in, such as `2030-04-15`, `-1.25%` or `$99.99`, and stays with an English name in front of it, as in `GPU 1`; a number in Persian or Arabic digits reads right to left with the words around it. In a Persian list, an item written in English or mostly in English, such as a name or a heading, takes the direction of the list and lines up with the Persian items around it, and the part of a right-to-left item or paragraph that wraps onto the next row stays right to left. The same holds for the choices in Claude Code's questions: when the question is Persian, every choice, including the field for your own answer, is drawn right to left, also while the mouse pointer is over it. Lists under an English heading, long English sentences and code on their own lines keep their direction. Lines are drawn before they scroll into the scrollback, so long answers read correctly there too.
- It only changes what is displayed. What you type, the conversation history and what the model sees stay exactly as they are.
- Window resizes, Ctrl+Z and closing the terminal are handled; when the terminal closes, the agent closes with it.
- On Linux and macOS, and in the terminal of VS Code and Cursor on Windows, each right-to-left character is sent with an invisible left-to-right mark after it, so a line keeps the order rtlfix drew it in even where the terminal hands whole words to a text engine, as VS Code does when it draws its terminal without the GPU.
- On macOS, rtlfix uses the `script` that comes with macOS. On Windows, a small pseudo console helper takes the place of `script`. It is written in C# and built on first use with the compiler that comes with Windows, then kept in `%LOCALAPPDATA%\rtlfix`. It runs under the name of the program it hosts, such as `claude (rtlfix).exe`. In VS Code, Cursor and similar editors it uses a private copy of the console host the editor ships with, which passes the agent's output through exactly as written and leaves the editor free to update itself.

Claude Code reorders right-to-left text by itself when it detects VS Code, but without joining letters or mirroring brackets, and that result cannot be reordered again reliably. So rtlfix starts Claude Code without the VS Code hint and turns the matching features back on with Claude Code's own documented settings: IDE auto-connect, synchronized output, strikethrough and hyperlinks. Settings you have chosen yourself always win.

Claude Code also uses that hint to choose how far the mouse wheel scrolls in fullscreen mode: in VS Code a notch moves three lines, and a fast spin moves up to 36 lines per notch. Without the hint it moved three lines at most and one line per notch while the wheel spun fast. Claude Code has no setting for this, so on Linux and macOS rtlfix gives each notch the distance Claude Code scrolls in VS Code by passing the wheel event on as many times as that takes. Lists that move one item per notch, such as `/resume`, `/model` and `/config`, get the wheel unchanged. A speed you set with `/scroll-speed`, or acceleration turned off with `wheelScrollAccelerationEnabled`, is followed.

On Windows, Claude Code always reorders right-to-left text itself. There rtlfix leaves Claude Code's settings alone and turns each line back into reading order before drawing it. Claude Code uses the Unicode bidirectional algorithm without mirroring brackets, so rtlfix tries both directions, keeps the reading order that Claude Code would have drawn exactly as it did, and among those prefers the one with brackets, punctuation, percent signs, dates and units in their usual places. A table row is turned back as a whole, because Claude Code reorders it as one line, and rtlfix takes a reading that puts every column line where the border line next to the row has a junction, so the cells stay in their columns. In the prompt it is the other way round: there Claude Code colors a command such as `/btw` or a word such as `ultrathink`, and turns each colored part and the text before and after it on its own. rtlfix turns these parts back one by one, and checks the result against the place of the cursor.

In a line that mixes Persian and English, two different original orders can come out of Claude Code's reordering exactly the same, so no rule about the line itself can always tell them apart. rtlfix therefore checks each line against Claude Code's own record of the conversation, the session file it keeps under `~/.claude/projects`, and takes the order that is written there. rtlfix reads the latest part of the file first and the rest of it in the background, newest part first, so answers from earlier in a long conversation, or one you resumed, are checked too. Claude Code saves an answer when it is complete; a line drawn while the answer was still coming in is drawn again at that moment if it was wrong. What you type is checked against your own key presses, which rtlfix keeps in memory only, and a prompt you bring back from an earlier session against Claude Code's list of your prompts, `~/.claude/history.jsonl`. Both files are only read, never changed, and nothing leaves your machine.

Pi leaves the order of the text alone on every system, so what rtlfix draws there is the same on Linux, macOS and Windows. It follows Pi's own way of drawing a screen:

- The line that marks a quote stands on the right of a Persian quote, on each of its lines.
- What Pi lays over the text, such as its scrollbar, the `Copied!` note, the way back to the latest message and the search box, stays where Pi puts it. The lines under it do not move.
- A command such as `/skill:name` stays in front of the sentence you type after it.
- When a question from Pi or one of its extensions is Persian, the choices and the answer field are drawn right to left with it.
- In lists with columns, such as `/resume` and the command menu, each column keeps its place in a line that reads right to left, and the name of a Persian session keeps its word order in the footer and in the tab title.
- VS Code reports keys to Pi in the detailed form of the Kitty keyboard protocol. A held arrow key keeps moving the way the line is drawn.
- In fullscreen mode, Backspace or Delete removes the text you selected with the mouse in the prompt, and `Ctrl+C` with such a selection keeps what you typed. Pi by itself can only copy a selection, and it drops the one you make by double-clicking the first letter of a word there; with rtlfix every letter of the word works.

The bidirectional algorithm passes all 862,000 cases of Unicode's official conformance tests (`BidiTest.txt` and `BidiCharacterTest.txt`, Unicode 18.0), and the character widths match xterm.js exactly.

## FAQ

**The text looks reversed with rtlfix.**
Your terminal already handles right-to-left text (for example GNOME Terminal or Konsole). Run your agent directly there. `rtlfix demo` tells you which case you are in.

**In VS Code every Persian word reads backwards, letter by letter.**
VS Code is drawing its terminal without the GPU: `terminal.integrated.gpuAcceleration` is `off`, or VS Code turned GPU drawing off after losing the GPU, for example when a laptop woke from sleep. An agent you start with rtlfix reads correctly either way. For text you print on Windows with `rtlfix "text"` or `… | rtlfix`, set `"terminal.integrated.gpuAcceleration": "on"` in VS Code's settings; for a Windows machine you open with Remote-SSH, set it in that machine's Remote settings (`Preferences: Open Remote Settings`). Open terminals switch over at once.

**Persian letters show up as empty boxes.**
The terminal's font has no Arabic glyphs. Add a font that has them, for example DejaVu Sans Mono or Vazir Code, to `terminal.integrated.fontFamily` in VS Code.

**I typed `rtlfix ls` and it printed a hint.**
Text mode prints the words you give it. To run a program, use `rtlfix tui ls`; `claude`, `qwen` and `pi` have their own shortcuts, and `rtlfix add` makes one for any other program.

**Does it work on Windows and macOS?**
Yes, natively: on macOS in VS Code's terminal and other terminals without right-to-left support, and on Windows in PowerShell or the command prompt, for example in VS Code's terminal. It also works inside WSL. Text mode (`rtlfix "text"`) works everywhere Node.js runs.

**Does it change what the model reads?**
No. rtlfix only rewrites the bytes on their way to your screen.

## Limitations

- Copying with the terminal's own selection copies the joined glyphs in display order, and the terminal's search box cannot find Persian text. To get the original text, copy from the agent itself: select with the mouse in the fullscreen mode of Claude Code or Pi, or use `/copy`.
- In Pi, a selection that holds joined emoji, such as a family, is not deleted as a whole; Backspace then does what it does in Pi. Undo brings text deleted this way back one letter at a time.
- On a right-to-left line the arrow keys follow the line's direction; inside an English word on such a line they move the other way, as in most terminals with bidi support.
- On Windows, rtlfix draws a mouse selection itself, because Claude Code's own selection follows its display order there: a drag anywhere, and a double or triple click in the text you are typing. When you press Backspace, Delete or Ctrl+H, rtlfix tells Claude Code what is selected, so the text is deleted as on Linux. `Ctrl+C` copies it and leaves the prompt as it is. Single clicks, double-clicks elsewhere and the scroll wheel still go to Claude Code. A drag past the top or bottom of the window does not scroll.
- On Linux and macOS, while a Claude Code panel such as `/btw` is open, the wheel scrolls it at most three lines per notch, as Claude Code does outside VS Code.
- When you make the terminal narrower, VS Code re-wraps the lines already in the scrollback, which can split right-to-left lines there. What is on screen is redrawn correctly.
- Something an agent draws on top of a line of text, such as a floating hint, is laid out together with that line.
- Tables keep their left-to-right column order; the text inside each cell is laid out right to left.
- Claude Code removes invisible direction marks (LRM and RLM) from what it prints. On Linux and macOS nothing is left of them, so a line is laid out by its visible text alone.
- Claude Code removes the Persian half-spaces (ZWNJ) from the answers in a `/btw` side chat, and on Windows from everything it prints. On Windows rtlfix reads them back from Claude Code's session file once an answer is saved. Until then, and in a side chat, it puts them back from what it knows of Persian spelling, so a rare compound or a name may stay joined, and where two words share their letters, such as نام&zwnj;های and نامه&zwnj;ای, it may pick the wrong one. Text copied with Claude Code's own keys from a side chat has no half-spaces.
- On Windows, Claude Code has already reordered each line by the time rtlfix sees it, and rtlfix works the original order back out, checking it against Claude Code's session file once the answer is saved. While Claude Code works on something else, an answer in a `/btw` side chat is saved only when that work ends. Until then, and for text that is in none of the places it looks, it goes by the line itself, the lines around it and what the line held a moment before, so a very short line such as `Hello سلام` can read in the wrong order. In Claude Code's classic renderer, a line that scrolled out of the window before the answer was saved keeps that first reading. In a very long conversation, rtlfix keeps about three million letters of right-to-left text from the session file, and answers older than that are judged by the line alone.
- On Windows, when the terminal itself runs on the console built into Windows, that console gives marks such as the tanvin in «مثلاً» a column of their own. rtlfix leaves room for them, so right-aligned lines with such marks end a few columns short of the edge.
- Outside VS Code and similar editors, for example in Windows Terminal, rtlfix uses the console host built into Windows. That console counts the Persian half-space (ZWNJ) as a column, which can shift parts of Claude Code's screen when an answer contains half-spaces.

## Development

```bash
git clone https://github.com/VahidJbrl/rtlfix.git
cd rtlfix
npm test
```

There are no dependencies to install. The code lives in `src/`:

| File | Purpose |
|---|---|
| `relay.mjs` | Screen model and redrawing of right-to-left lines |
| `pi.mjs` | What Pi's screen looks like: quotes, dialogs, menus and what is laid over the text |
| `pointer.mjs`, `erase.mjs`, `keys.mjs` | Mouse and keyboard: selections, deleting them, and keyboards with other letters |
| `bidi.mjs` | Unicode Bidirectional Algorithm (UAX #9) for a single line |
| `shaping.mjs` | Arabic letter joining |
| `width.mjs` | Character widths, the same as xterm.js |
| `unicode-tables.mjs` | Unicode data, generated by `scripts/gen-unicode-tables.mjs` |
| `tui.mjs` | Starting the program in a pseudo-terminal |
| `windows.mjs`, `conpty.cs` | The same on Windows: finding the program, quoting its arguments, and the pseudo console helper |
| `text.mjs` | Text mode, wrapping and alignment |
| `cli.mjs`, `agents.mjs`, `setup.mjs` | Command line, shortcuts, `demo`, `doctor`, `install` |

`unicode-tables.mjs` is built from the Unicode Character Database: the current version for bidi classes, mirroring, brackets and joining, and version 12.1.0 for widths, because those are the tables xterm.js uses:

```bash
node scripts/gen-unicode-tables.mjs path/to/ucd path/to/ucd-12.1.0
node scripts/bidi-conformance.mjs path/to/ucd
```

## License

[MIT](LICENSE) © Vahid Jebraeeli
