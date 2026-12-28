# Changelog

## 1.5.3 (2026-12-27)

Copy and paste work in every keyboard language: `Ctrl+V` and `Ctrl+C` in Claude Code, Qwen Code and Pi.

- On Windows, `Ctrl+V` pastes every time. VS Code pastes into a terminal itself, except where it sees a PowerShell prompt: there it sends only the key. It keeps one note of this for all its terminals. So when a command in another terminal ended and PowerShell showed its prompt again, `Ctrl+V` in Claude Code sent only the key, until you switched terminals, and Claude Code on Windows does nothing with that key. This happened in every keyboard language, with and without rtlfix. rtlfix now reads the clipboard when it gets the key and pastes the text itself: in the prompt, a `/btw` side chat, your own answer to a question and every other field.
- On Windows, `Ctrl+V` also pastes a copied picture into Claude Code. Only `Alt+V` did so before.
- On Windows, `Ctrl+C` copies the text you selected with the mouse and leaves the prompt as it is. In VS Code it emptied the prompt, in every keyboard language, because rtlfix knew this key only in its older form and not in the one VS Code sends. `Esc` and `Ctrl+X` keep such a selection.
- In Qwen Code, `Ctrl+C` and the other shortcuts work while the keyboard is set to Persian, Arabic or Hebrew, on every system. In VS Code they did nothing there, so you could not stop or leave Qwen Code without changing the language.

## 1.5.2 (2026-12-27)

In a `/btw` side chat, what you type stays in place on every line, and the `⏎` sign stays after your text.

- On Windows, in versions before 1.5.1, the `⏎` sign stood between `❯` and the first word of a Persian line, and the cursor was two columns off. 1.5.1 put that right for a text of one line. This version does the same for longer texts.
- On Windows, a line below the first one no longer jumps when you type a space at its end. Above the prompt it moved two columns to the right, and beside the chat it changed sides, with its letters apart, until the next letter.
- On every system, the text after an empty line in the field is part of it. It stood two columns too far to the right, and beside the chat it was not laid out at all.
- On Windows, the first line of the field stays next to `❯` when a line below it is longer.
- An edit in the middle of a line keeps the order of its words and numbers. On Windows, a line with an English word at one end could change sides while you edited it.
- In a line that starts with English, a number typed right after a Persian word, as in the name of a file, stays there on Windows.
- Arrows between words, as in `منو  → تنظیمات  → نمایش`, no longer make rtlfix take a prompt for the row of tabs above a question.

## 1.5.1 (2026-12-27)

On Windows, a line with `/btw`, another command or a word such as `ultrathink` keeps its order while you type it. On every system, what you type into a `/btw` side chat reads right to left.

- Claude Code on Windows turns each line around itself. In the prompt it does so part by part: a command or word that it colors, and the text before and after it, are each turned on their own. rtlfix read such a line as one piece, so a line such as `/btw به من بگو چطور apple tree ها را بهتر کنیم` came out with its parts swapped, no space after `/btw` and the cursor in the wrong place as soon as it held an English word. rtlfix now turns each part back on its own. This holds for a command or a colored word anywhere in the text, on every line of a long prompt, while you move the cursor through it, for a prompt brought back with the up arrow, and while something else has the focus. Clicks, the arrow keys, and selecting, copying and deleting follow.
- In the prompt, rtlfix also checks the order against the place of the cursor, the word at which the line was wrapped, and Claude Code's list of your earlier prompts (`~/.claude/history.jsonl`, which it only reads). A prompt from an earlier session now reads right when you bring it back.
- In a side chat docked beside the chat, the text you typed was not laid out at all, on any system: its letters stood apart and ran from left to right. The field now reads like the prompt, with the cursor, the arrow keys and clicks in place. In a side chat above the prompt, the words you typed and the `⏎` sign came out in the wrong order on Windows.
- The direction of a prompt that starts with a command is now that of the sentence after it. `/btw این API call` reads right to left from its first Persian letter on, in Claude Code, Qwen Code and Pi. The command counted as an English word before, so such a line could change sides while you typed. In Qwen Code, a command also stays apart from an English word after it, as in Claude Code since 1.4.33.
- A Persian session name stays in its place in the line above the prompt. It was moved to the other end of that line.
- On Windows, the line numbers and the `+` and `-` signs of a changed file stay in front of a Persian line, and the name of a tool stays in front of its text, as in `Agent(...)`. They came out at the end of the line.
- On Windows, the lines of a Persian paragraph line up after you scroll through a conversation or resume one. Some of them could stand one column further left.
- On Windows, a command with Persian text in it stays on the left when Claude Code asks whether to run it.
- On Windows, half-spaces you type show in the prompt. Claude Code leaves them out of what it draws there.
- On Windows, a short line such as `API چیه` keeps the order it was typed or saved in.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.5.0 (2026-12-27)

rtlfix works with Pi: `rtlfix pi`, on Linux, macOS and Windows, in Pi's fullscreen and regular modes.

- Everything rtlfix does for Claude Code is there in Pi too: joined letters, word order, brackets, lists, tables, numbers and dates, half-spaces, the cursor, arrow keys, mouse clicks, selections, tab titles, resizing, Ctrl+Z and the text that stays in the terminal after you leave.
- A Persian quote has its line on the right, on every line of the quote. English quotes, tables and boxes stay as they are.
- Pi lays its scrollbar over the last column while you scroll, and notes such as `Copied!` and `Jump to latest message` over the text. They stay whole and in their place, and the lines under them no longer move or change sides when they come and go. The search box stays in its corner, with the lines read on beside it.
- `/review API برای چیست؟` reads with the command first, as you type it and after you send it.
- The choices of a Persian question from Pi or an extension are all drawn right to left, English ones too, with the arrow pointing at the text. So is the field for your own answer.
- In `/resume` and the command menu, a Persian line keeps its columns: a name that ends with an English word, such as `راهنمای نصب در Linux`, no longer has that word at the far end of the line. The same name keeps its order in the footer and in the title of the terminal tab.
- A held arrow key moves on in one direction. VS Code reports the repeats of a held key to Pi in another form than the first press, and rtlfix now knows both.
- Shortcuts such as `Ctrl+C`, `Ctrl+W` and `Ctrl+O` also work in Pi while the keyboard is set to Persian, Arabic or Hebrew.
- Backspace or Delete removes the text you selected with the mouse in Pi's prompt, and `Ctrl+C` with a selection there keeps what you typed.
- A double click on the first letter of a word in Pi's prompt selects the word, and a triple click on the first letter of a line selects the line. Pi drops the selection there, and in a Persian word that letter is the rightmost one, where a click often lands.
- `rtlfix add <program>` gives a program its own shortcut, for example for a script that starts an agent: after `rtlfix add mylauncher`, `rtlfix mylauncher` starts it with right-to-left text drawn correctly. `rtlfix remove` undoes it.
- On Windows, marks such as the tanvin in «لطفاً» and the hamza in «ادامهٔ» are drawn in every line. Since 1.4.23 rtlfix left them out of lines that reach the right edge, such as every prompt, because VS Code's console seemed to lose a line there. That came from the way it was measured: VS Code's console passes such lines on as they are.
- On Windows, Persian in VS Code stays readable when VS Code draws its terminal without the GPU, as on Linux and macOS since 1.4.23. The setting `terminal.integrated.gpuAcceleration` is no longer needed for an agent started with rtlfix.
- On Windows, a batch file started through rtlfix reads its arguments with `%1` as if you had typed them at the prompt. Until now only handing them all on with `%*` worked.
- In every program, a table cell without Persian text takes its direction from the cell above it only while that line is still on the screen. After a redraw it could follow a line that was already gone.
- Otherwise Claude Code and Qwen Code are drawn exactly as before.

## 1.4.37 (2026-12-23)

On Windows, a number stays in its place after an English word that carries a Persian plural ending, in tables, answers and typed text.

- Claude Code on Windows turns each line around itself. When an English word is written together with a Persian plural ending, such as `appهای تازه` or `GPUها`, and a number comes at the end of the Persian part, Claude Code draws that number right next to the English word. A table row `| appهای تازه | 14.2 |` came out as `app14.2 │ های تازه`, with the number in the wrong column and a column line inside the first cell, and a line such as `appهای تازه: 14.2` read `app14.2 :های تازه`. rtlfix took a number that touches an English word on screen as part of that word, as in `GPT4` or `x86`, so it never tried the order in which the number belongs to the Persian part, even when the column lines of the table or the text Claude saved pointed to it. It now tries that order as well, but only when the Persian part starts with a plural ending (`ها`, `های`, `هایی` and their forms), since only then can the way Claude Code turns the line bring the number next to the English word. A plural ending that would stand alone as a word also counts against a reading, so the right order is found without the saved text too, as in a `/btw` answer or while an answer is still coming in. A number in Persian digits with the Persian decimal mark, such as `۱۴٫۲`, moves as one number.
- This holds wherever Claude Code draws text on Windows: tables and lines in answers, `/btw` answers, and what you type in the prompt, a `/btw` side chat or a question's answer field, also for a prompt brought back from an earlier session. A number written together with an English word, such as `S20`, `D1`, `GPT4` or `X100`, stays with it as before. Linux and macOS draw every line exactly as before.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.36 (2026-12-20)

On Windows, text you select in the prompt with the mouse is deleted by Backspace or Delete, as on Linux and macOS.

- On Windows, rtlfix draws and copies a mouse selection itself, so that Persian is selected and copied in reading order. Claude Code did not know about that selection, so Backspace or Delete took out only one letter. rtlfix now tells Claude Code which text is selected, at the moment you press Backspace, Delete or Ctrl+H, and Claude Code deletes it as it does on Linux. This works for a selection made by dragging, by a double click (one word) or by a triple click (the whole line), and for a selection that runs over two lines of a long prompt. The clipboard keeps the selected text in reading order.
- On Windows, a double click on a Persian word in the prompt selected and deleted a different word, such as `آزمایشی` and `یک متن` for a click on `متن`. Claude Code looks for the word in the order it draws the line, not in the order it was typed. rtlfix now finds the word itself with Claude Code's rules (letters, digits and `_ - . / ~ + \` make one word, a run of spaces or of other signs is one piece), and a triple click selects the line.
- On Windows, Ctrl+C with text selected emptied the prompt. On Linux it only ends the selection and keeps what you typed. It now does the same on Windows. Esc and Ctrl+X keep the selection, as on Linux.
- The letter under the cursor no longer looks unselected inside a selection.
- A mouse report or key that reaches rtlfix in two pieces is put back together before it is placed, so a click is not sent to the wrong spot. A lone Esc is passed on after 25 ms.
- Claude Code itself does not delete selected text in a question's own-answer field, on any system. There, Backspace deletes one letter on Linux, macOS and Windows alike.

## 1.4.35 (2026-12-20)

On Windows, an answer typed into a question keeps the order it was typed in, and a question's tabs keep theirs. A Persian paragraph that quotes English reads right to left everywhere.

- On Windows, an answer typed into a question's own-answer field (Type something) could be drawn in the wrong order once it wrapped onto a second line. The field moves up a row when it wraps, and rtlfix lost track of how the line had been drawn. Claude Code on Windows turns each line around itself, and a line such as `این بخش مهم است ... با style رسمی ... در shared` has two possible original orders that look the same on screen. rtlfix now remembers what you type, in memory only and never saved, and picks the order you typed. This covers every place you type: the prompt, a `/btw` side chat, a question's answer field and its notes. When it has not seen the text being typed, as with a prompt brought back from an earlier session, it reads a typed line right to left, since nine in ten typed lines that mix Persian and English start with Persian.
- The rule from 1.4.30 that reads a wrapped line by the space Claude Code keeps at its end no longer applies to text that is being typed. The typing field drops that space, so the rule read such lines the wrong way.
- A Persian paragraph whose first line is mostly an English quotation, such as `Atlas ثبت شد. سایت نوشت «Thank you. Your request has been received and saved.» و ...`, was drawn left to right on that line and right to left on the next. Text inside « » and “ ” no longer counts when rtlfix decides the direction of a line. It already did not count for whole paragraphs. The line now reads right to left on Linux, macOS and Windows. In the other direction, an English sentence that quotes Persian, such as `He wrote «سلام دنیا» in the note.`, now stays left to right.
- The tabs above a question in Claude Code 2.1.353 (`Ask  میوه   رنگ   Submit`) and the header of a single question (`Ask · میوه`) keep Claude Code's order, with each label shaped in its place and the selected tab still highlighted. They were drawn as one right-to-left line, and on Windows two Persian tabs could change places.
- On Windows, the list of answers shown before Submit (`میوه:  Not answered`) reads as on Linux. Claude Code turns the label and the answer around separately there, and rtlfix now reads them back the same way.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.34 (2026-12-20)

A slash command also stays in front at the moment a message is sent.

- With 1.4.33 the command and the sentence after it kept their order while you typed, but for a moment after you pressed Enter, the line with your message showed them in the old order again. Claude Code draws the `❯` in front of a message you sent in a color of its own, and rtlfix now finds the command after it whatever its color.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.33 (2026-12-20)

A slash command stays in front of the Persian sentence typed after it.

- In `/btw API برای چیست؟` the command and the English word after it were drawn as one English phrase, so read right to left the line seemed to start with `API` and then `/btw`. rtlfix now keeps a command at the start of what you type apart from the sentence after it: the command comes first, at the right end of a Persian line, and the sentence is drawn as it would be on its own. This holds while you type, for a message you sent, for a prompt you bring back with the up arrow, and for the question at the top of the `/btw` panel.
- On Windows, a line of this kind that is drawn in one go, such as a message you sent, a prompt brought back with the up arrow or the question in the `/btw` panel, could come out with the command at the left end and its slash on the wrong side, as `btw/`. It is now drawn as on Linux.
- On Windows, the question at the top of the `/btw` panel keeps the spelling you typed, like the prompt and your messages. 1.4.32 added half-spaces to it.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.32 (2026-12-20)

Persian half-spaces are drawn again where Claude Code drops them, and a `/btw` side chat is laid out like a screen of its own.

- In the side chat that `/btw` opens while Claude is working, پنجره&zwnj;ی was drawn as پنجرهی and می&zwnj;شود as میشود. Claude Code removes every half-space (ZWNJ) from such an answer before it shows or saves it, so the original cannot be looked up. rtlfix now puts them back from what it knows of Persian spelling: the prefixes of verbs, plurals, words that end in a silent he, comparatives and superlatives, common compounds, and any word already seen with its half-space in the same window. On several thousand of Claude's Persian answers about 98 of 100 half-spaces came back, and about 90 of 100 in encyclopedia articles, which are full of names. A rare compound or a name may stay joined.
- On Windows, Claude Code removes the half-spaces from everything it prints, so the same words were drawn joined in the normal chat too. There rtlfix takes them from Claude Code's session file, exactly as they were written, as soon as an answer is saved, and from its own knowledge until then. Text you select with the mouse is copied with its half-spaces as well.
- What you type stays as you typed it: the prompt, your messages, and the questions and tab names of a side chat.
- The arrows at the ends of a scrollbar stay in the bar's column. Beside a Persian line they were taken for a part of the text and drawn at its other end.
- The text of a side chat no longer moves sideways when its scrollbar appears or goes away.
- Lists in a side chat are indented as in the chat itself, with wrapped lines under the text of their item. On Windows, the dash or number of an item was drawn at the left end of the line there, and is now in front of the text.
- While a window is docked at the side, the chat beside it keeps its indents.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.31 (2026-12-19)

Numbers in Persian lines stand where they belong and keep the form they are written in.

- A number in Persian digits that follows an English word reads with the Persian words after it. In `از روش Atlas ۲٫۴ تا ۲٫۸ برابر کمتر است` the `۲٫۴` was drawn to the right of `Atlas`, so read right to left the line seemed to say `از روش ۲٫۴ Atlas تا ۲٫۸`, and `بخش CI: ۴۰ تست قبول شد` came out the same way. The Unicode rules make Persian digits part of an English word in front of them, while the Arabic digits `٠` to `٩` stay with the right-to-left text; rtlfix now treats both sets alike. A number in Persian digits in front of an English word, such as `۱۲ MB`, reads right to left again as well: 1.4.4 had turned these pairs around together with the street addresses and dates in Latin digits it was made for.
- A number in Latin digits keeps the form it is written in. After a Persian word, `2030-04-15` was drawn as `15-04-2030`, `212-555-1234` as `1234-555-212`, `2001-2015` as `2015-2001`, `-1.25%` as `%1.25-` and `$99.99` as `99.99$`. This covers signs, currency and percent signs, dates, phone numbers, ranges and sizes such as `24×36`. A sign written after the number, as in `0.5%-`, still goes to its left, and numbers in Persian digits keep the usual Persian order.
- A number written into an English word stays whole: `4-bit` was drawn as `bit-4`, `12(b)` as `(b)12`, `03_notes.pdf` as `notes.pdf_03` and `25°C` as `C°25`. A range in front of an English word moves as a whole, so `3-4 PM` no longer turns into `4 PM-3`.
- In a nested list, an item that starts with an English word keeps its letter at the right margin. `a. Atlas` was drawn as one English phrase, with the letter on the left of the text.
- Claude Code drops the invisible direction marks in an answer, such as one the author put in front of `۲٫۴` to hold it in place. On Windows it applies them before it drops them, and rtlfix now recognizes a line that only such a mark can explain and keeps its order.
- Names with a number in Latin digits, such as `GPU 1` or `Windows 11`, street addresses, and numbers inside English sentences are drawn as before. All of this applies on Linux, macOS and Windows alike.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.30 (2026-12-16)

On Windows, a wrapped line that starts with an English word reads right to left even when Claude Code's session file does not settle it.

- Claude Code on Windows gives each line the direction of its first letter, so a line of a Persian question, choice or paragraph that starts with an English word, such as `Atlas فهرست کتاب های تازه را از سه فروشگاه می گیرد`, is laid out left to right, and its two possible original orders look the same on screen. rtlfix takes the order from Claude Code's session file. When the file did not settle it, the line came out with the English word on the left and the rest of the sentence in the wrong order, and a line inside a description took the direction of the line above it.
- rtlfix now also reads a sign Claude Code leaves on lines it wraps: it keeps the space after the last word, and a line it turns around as right to left carries that space at its start. A wrapped line without that space, narrower than another line of the same paragraph, whose next line could not have fitted its first word on it, was laid out left to right, and rtlfix now reads it that way. This comes before the older rule that gave such a line the direction of the line above it, which stays for the last line of a paragraph.
- A line that fills the whole width of a question has no room for that space. It is read the same way unless the next line starts with an English word too, as when a name such as `Claude Code` is split between the two lines.
- When rtlfix reads the session file while Claude Code is still writing it, it now uses only the bytes that were really read and stops at any byte not yet written, so no line of the file is skipped.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.29 (2026-12-05)

On Windows, a table row that starts with an English cell keeps its Persian and number cells in their columns.

- Claude Code on Windows reorders each table row as one line, column lines included. In a row such as `| Basic | طرح ساده (ماهانه) | 12.50% / 3.25% | 8.75% / 1.50% |`, the first cell is English, so the row counts as left to right, and everything from the Persian cell to the last number becomes one right-to-left run: the cells came out in reverse order, the numbers swapped places and the percent signs landed in front of them. A header such as `| Plan | توضیح | 2024 | 2025 |` came out with its years in reverse order the same way. rtlfix turned such a row back only when it found it in Claude Code's session file, so a window started before 1.4.24, or a table that is not in that file, kept the scrambled row.
- rtlfix now also uses the table itself: of the readings that Claude Code would have drawn exactly as it did, it takes one that puts every column line where the border line above or below the row has a junction. Such rows now come out right with or without the session file. When both directions fit, a reading found the usual way is preferred over one found only by this search, and then a reading whose cells start right after the column line, as Claude Code lays out a cell.
- Linux and macOS are unchanged: there Claude Code does not reorder anything.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.28 (2026-12-04)

In Claude Code's fullscreen mode on Linux and macOS, the mouse wheel scrolls as far and as fast as it does in VS Code without rtlfix.

- Claude Code picks its wheel speed from the hint that tells it it runs in VS Code: there a notch moves three lines, and a fast spin moves up to 36 lines per notch. rtlfix hides that hint so that Claude Code leaves the order of Persian text alone, and without it Claude Code scrolled three lines per notch at most and one line per notch while the wheel spun fast, so ten quick notches moved 12 lines instead of about 220. The difference was easy to see next to a session on Windows, where Claude Code keeps the hint.
- rtlfix now gives each notch the distance Claude Code scrolls in VS Code, by passing the wheel event on as many times as that takes. Lists that move one item per notch, such as `/resume`, `/model` and `/config`, get the wheel unchanged, and so does the panel of `/btw`.
- A speed you set with `/scroll-speed`, or acceleration turned off with `wheelScrollAccelerationEnabled`, is followed, also when you change it during a session.
- Windows is unchanged: there Claude Code keeps the VS Code hint and scrolls this way by itself.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.27 (2026-12-04)

On Windows, lines of answers from earlier in a long or resumed conversation are drawn in order too.

- Since 1.4.24, rtlfix checks each line on Windows against Claude Code's session file, but it read only the last four megabytes of that file. A conversation with long tool output can grow to hundreds of megabytes, so the lines of an earlier answer, for example after `claude --resume` or when you scroll back, were judged by the line alone, and a line that ends with an English date, such as `... اعتبار این کارت تا June 14, 2026`, could show the date at its start. rtlfix now also reads the rest of the file in the background, newest part first, and keeps the right-to-left text it finds there, up to about three million letters for each file.
- Only lines that hold right-to-left text are read, a single line over two megabytes is skipped, and tool calls, tool output and thinking count only by their first 4,000 characters. Reading back through a 400 MB session took about one second of work in total, spread over half a minute.
- Looking up a line stays fast: a compact index rejects most lines that are not in the file within microseconds, and a line that was found stays found when Claude Code saves again.
- A Claude Code window started before a new version of rtlfix was installed keeps the version it started with. Restart it, for example with `claude --resume`, to use the new one.

## 1.4.26 (2026-12-04)

A Persian tab title reads in order.

- A program can set the title of its terminal tab, and Claude Code puts the name of the conversation there. VS Code and most terminals lay out tab titles left to right, so in a Persian title that ends with an English word, such as `راهنمای نصب برنامه در Linux`, the English word was drawn on the right, before the first Persian word, instead of at the end of the title. rtlfix now marks such a title as right-to-left text with two invisible characters, U+2067 and U+2069, so it reads in order. The status mark in front of a Claude Code title, such as `✳`, stays in front.
- A title is marked only when its text reads right to left, by the same rule rtlfix uses for a line on screen. English titles, and other sequences such as links, pass through unchanged.

## 1.4.25 (2026-12-04)

On Windows, rtlfix finds Claude Code's session file a little more reliably.

- When Claude Code's record of its running sessions cannot be read, rtlfix follows the session files written since it started. A file system that rounds file times could make a file written right at the start look older than it is; rtlfix now allows two seconds for that. Nothing else changes.

## 1.4.24 (2026-12-04)

On Windows, lines that mix Persian and English are drawn in the order Claude Code wrote them.

- On Windows, Claude Code reorders right-to-left text itself before rtlfix sees it, and in a line that mixes Persian and English, two different original orders can come out exactly the same. A numbered line that starts with an English name, such as `2. Alpha Model X-100: 155 در فروشگاه شمال، یا 160 در فروشگاه جنوب`, could be drawn with the name at its end, a line of a paragraph that starts with an English word could be drawn left to right, and a sign that ends a line, such as `&`, `=` or a closing quote, could move to its start. Earlier releases taught rtlfix one such case at a time. rtlfix now checks each line against Claude Code's own record of the conversation, the session file under `~/.claude/projects`, and takes the order written there. The file is only read, never changed, and nothing leaves your machine.
- Claude Code saves an answer when it is complete, so a line drawn while the answer was still arriving is drawn again at that moment if it was wrong. In the classic renderer, a line that already scrolled out of the window keeps its first reading.
- The letters Claude Code gives the items of a nested list, such as `a.` or `ii.`, are taken as list markers, like `1.`, so on Windows such an item keeps its letter in front and its text in order.
- Text that is not in that file, such as what you are typing, is drawn as before.
- Linux and macOS are unchanged; there Claude Code leaves the order of the text alone.

## 1.4.23 (2026-12-02)

Persian stays readable when VS Code draws its terminal without the GPU, and on Windows a line with marks no longer moves the lines below it.

- VS Code normally draws its terminal on the GPU, cell by cell. When GPU drawing is turned off, or VS Code drops it after losing the GPU, for example when a laptop wakes from sleep, it draws the terminal as web text instead, and the browser reverses every Persian word on its own, so `سلام` reads `مالس`. On Linux and macOS, rtlfix now sends an invisible left-to-right mark after each right-to-left character, which keeps every word in place either way. Nothing else on screen changes, and text mode does the same when it writes to a terminal.
- On Windows, the console between rtlfix and VS Code redraws each line itself and does not take such marks well, so rtlfix does not send them there. When the agent runs on Windows, keep VS Code's terminal on the GPU with `"terminal.integrated.gpuAcceleration": "on"`; for a Windows machine you open with Remote-SSH, put it in that machine's Remote settings.
- On Windows, in VS Code's terminal, a right-aligned Persian line that reached the right edge and held a mark, such as the tanvin in «مثلاً», made VS Code's console lose a line: everything below it was drawn one row too high, and a blank line seemed to vanish. That console counts each mark as a column when it redraws a line. rtlfix now draws such a line without its marks, so the screen stays in place. Lines with room for their marks keep them.

## 1.4.22 (2026-12-01)

A terminal tab on Windows is named after the program running in it, not after rtlfix's helper.

- In VS Code on Windows, a terminal tab is named after the first program under the shell, unless that program is an agent VS Code knows, such as Claude Code, which names the tab itself. Under rtlfix that first program was rtlfix's pseudo console helper, `conpty-` and twelve hex digits, so a tab running Qwen Code or any other program was named something like `conpty-4308d7692c04`. The helper now runs under the name of the program it hosts, for example `qwen (rtlfix).exe`, so the tab reads `qwen (rtlfix)`.
- Claude Code tabs keep the title Claude Code gives them.
- To have a tab show the title its program sets, such as the title Qwen Code gives a chat, set `"terminal.integrated.tabs.title": "${sequence}"` in VS Code's settings. rtlfix passes window titles through unchanged.
- The helper is still built once for each version and kept in `%LOCALAPPDATA%\rtlfix`. Earlier builds are removed once no running session uses them.

## 1.4.21 (2026-11-29)

A number after an English word and «،» stays with the Persian words after it.

- In a Persian line such as `Build: از March 3، 12 تا از 40 فایل عوض شده است.` the count `12` belongs to `12 تا از 40 فایل`, but it was drawn inside the English words before the comma, as `March 3، 12`. Read right to left the line seemed to say `از 12، March 3 تا`, as if the dates were mixed up. rtlfix now draws a number that comes right after «،» on the Persian side when a Persian word follows it, so the line reads `از March 3، 12 تا از 40 فایل`. The same goes for `در Test Suite، 14 تست رد شد.` and for signed numbers such as `در Model A، +2.5% بهتر شد`, which keep their sign.
- A number that belongs with the English words, such as the year in `(The Hobbit، 1937)`, is drawn as before.
- This applies on Linux, macOS and Windows alike.

## 1.4.20 (2026-11-22)

Times after «ساعت» stay in place on Windows.

- On Windows, a time that follows the Persian word «ساعت», such as `ساعت 2:00 PM`, could be drawn on the far side of that word, next to the English words before it. In `Review را بگذار روی Mon Jan 12، 3:00 PM. ساعت 2:00 PM زود است.` the time `2:00` sat right after `3:00 PM.`, so the line seemed to name two times for the same thing, and `ساعت PM` stood alone. rtlfix now takes «ساعت» before a number as the start of a time, as it already did for «سال» before a year, and no longer reads a clock time such as `2:00` followed by «ساعت» as a number of hours. A plain hour at the end of a sentence, as in `نتیجه حدود ساعت 5.`, also stays after «ساعت».
- Linux and macOS draw everything exactly as before.

## 1.4.19 (2026-11-22)

Questions with choices read right to left on Windows.

- In a question that Claude Code asks with choices, a Persian question that starts with an English name and ends with «؟», such as `Data Club نسخه تازه Python را لازم دارد؟`, came out left to right on Windows, with the English name at the left and the rest of the sentence read from the wrong end. It now reads right to left, as on Linux. The same goes for the list of questions Claude Code shows after you answer them or skip them.
- A Persian choice that ends with an English word, such as `آپلود CSV`, came out with the English word first when a description stood under the choice. Claude Code writes choices like this far more often than ones that start with English, so where nothing else tells the order of a short choice, rtlfix now reads it as starting in Persian. A choice that starts with an English word and goes on with «و» or «یا», or ends with a note in brackets, such as `Python بنویسد (پیشنهادی)`, keeps its order.
- The label of a single question, above it, keeps its checkbox on the right.
- The text of a long question in its frame, and the answers listed after the questions, sat one column away from where Linux puts them. They now line up.
- rtlfix no longer turns a line around because one letter of it happened to match what the same line showed a moment before.
- Linux and macOS draw everything exactly as before.

## 1.4.18 (2026-11-22)

Dates and numbers in Persian lines keep their order on Windows.

- A Persian line that ends with an English date such as `December 6, 2026` could come out scrambled on Windows: the year sat apart from the date, next to other words, and the start of the line ended up at its far end. When rtlfix works out the order of a line Claude Code has already turned around, it now keeps a date written as month, day, comma and year together, and it no longer takes a number of three or more digits next to a month name for a day.
- While an answer streams in, a list line can show only its `-` or `4.` for a moment. rtlfix used that moment as a reason to read the rest of the line the other way round, which could leave the whole line in the wrong order, or the next row of a wrapped item a few columns out of line. It now ignores an earlier frame that held no Persian text.
- A number with a unit written onto it, such as `1TB`, `256GB`, `$5.5K` or `854ms`, no longer loses its unit to the Persian word in front of it on Windows.
- Linux and macOS draw everything exactly as before.

## 1.4.17 (2026-11-22)

The status line under a Persian side question no longer jumps from side to side.

- While Claude Code answers a question asked with `/btw` in Persian, the `Answering…` line under it moved to the right edge and back several times a second. The spinning sign at the start of that line is sometimes a `*`, and rtlfix took the line for an English item in a Persian list, which since 1.4.13 follows the list to the right. rtlfix now tells Claude Code's status lines apart from list items, so the line stays on the left. The same holds for the line Claude Code shows while it retries a request, on Linux, macOS and Windows.

## 1.4.16 (2026-11-21)

A Persian command title no longer shifts while the command runs.

- On Windows, while Claude Code runs a command with a Persian description in fullscreen mode, the bullet in front of the description blinks. Each time the bullet went out, the description moved one column to the left, and back when it came on again. It now stays in place, the same as on Linux and macOS.

## 1.4.15 (2026-11-21)

The choices in Claude Code's questions stay in place.

- In a question asked in Persian, a choice written only in English, such as a place name, stayed on the left while the other choices were on the right. Every choice now takes the direction of the question, the field for your own answer too, so that line no longer moves when you start typing in it.
- A choice that mixes English and Persian no longer jumps to the left when you point at it with the mouse. Claude Code colors the line under the pointer, and rtlfix now looks past that color.
- A click in the empty part of a right-to-left line, past the end of its text, puts the cursor at the end of the text. Before, it landed one letter short, for example when you clicked at the end of the prompt to go on typing.
- When you type English into a field drawn right to left, the cursor stays after the last letter on Windows too, and the left and right arrow keys move through the English text in their usual direction.

## 1.4.14 (2026-11-21)

Claude Code's questions with choices look right while you choose and type.

- On Windows, the checkbox of the highlighted choice, and of the answer you type yourself, was drawn reversed at the far end of the line and moved along with the cursor as you typed, and an English word typed among Persian words, such as `csv` or `API`, landed in the wrong place. The checkbox now stays next to the number, and what you type keeps its order, also when you type in the middle of the text.
- A choice that mixes English and Persian no longer changes sides as the highlight moves on and off it.
- The left and right arrow keys switch to the next and previous question as expected. While a Persian choice was highlighted they worked the other way round. Inside text you type they still follow the line's direction.
- The question tabs at the top keep their order, each checkbox beside its label, the same on Linux, macOS and Windows. Claude Code sends the replacement character U+FFFD in place of a half-space in a tab label; rtlfix shows it as a space.

## 1.4.13 (2026-11-20)

English items in a Persian list line up with the rest of the list.

- In a Persian answer, a list item written in English or mostly in English, such as `Central Park:` or a name followed by a few Persian words, was drawn left to right with its number or bullet on the left, out of line with the Persian items around it. rtlfix now gives such an item the direction of its list: when the line that introduces the list, or the item it sits under, is Persian, the item is drawn right to left with its marker on the right. This works the same on Linux, macOS and Windows.
- English stays English: lists under an English heading such as `Sources:`, long English sentences inside a Persian list, and English answers keep their direction.
- The part of a right-to-left item or paragraph that wraps onto the next row stays right to left, even when that row holds only English words. A command or other text on its own line after a Persian sentence still starts at the left.
- In Claude Code's fullscreen mode, items keep their direction when the top of their list scrolls out of view, also under the prompt that Claude Code pins to the top while you scroll.

## 1.4.12 (2026-11-20)

Claude Code on Windows keeps working after the terminal is resized.

- Since 1.4.11, making the terminal wider during a Claude Code session on Windows, for example by closing a side bar or enlarging the window, could make rtlfix stop for the rest of that session. Persian then came out exactly as Claude Code sends it: words in reverse order, letters apart, and list markers and labels such as `summary` on the wrong side. Lines are now drawn again at the new width.
- After a resize, clicks and copied selections no longer use a line's layout from before the resize.
- If a single line ever cannot be laid out, only that line is shown as the program sent it, and rtlfix keeps working for everything else.

## 1.4.11 (2026-11-18)

Search boxes and typing in Claude Code on Windows.

- In Claude Code's search boxes on Windows, such as the one in `/resume`, rtlfix turned the whole box around like a table row. Persian text was drawn at the right edge while the cursor stayed at the left, away from it, and mixed Persian and English came out of order. rtlfix now turns back only the text inside the box, as Claude Code wrote it, so the text and the cursor sit where they do on Linux.
- In a search box with Persian text, the left and right arrow keys now move the cursor the way it looks, as they already did in the prompt.
- While you type on Windows, rtlfix uses what the line held a moment before to settle where each word belongs. A number or a hyphen typed after Persian words now stays where it was typed, in the prompt and in search boxes, and answers keep numbers in place more often while they stream in.

## 1.4.10 (2026-11-18)

Numbers stay with their units in Claude Code on Windows.

- Claude Code on Windows sends Persian lines already reordered, and rtlfix works out the original order before drawing them. Where a number stood between Persian text and an English word, it sometimes picked the wrong side: `16 GB` came out as `GB 16`, and in a list item that starts with an English name, a number could jump next to the name. rtlfix now knows common units such as GB, GHz, ms, oz, lb, ml, PM and days, and keeps a number in front of them, as on Linux.

## 1.4.9 (2026-11-17)

One cursor in Qwen Code's prompt.

- Qwen Code draws its own cursor in the prompt: a highlighted space on Linux and macOS, an underlined one on Windows. When an English word ended a Persian line, rtlfix put that cell at the far left of the line while the real cursor stood after the English word, so a second cursor or a stray underline showed until the next space. Now both sit where the next letter goes.

## 1.4.8 (2026-11-17)

Qwen Code's scrollbar stays on the right.

- Qwen Code shows a scrollbar in the last column for a moment after each scroll or update. On lines with Persian, rtlfix turned it around with the text, so thick bars flashed on the left of the text. It now stays in the last column, and the text beside it no longer shifts when the scrollbar appears or hides.

## 1.4.7 (2026-11-16)

Persian in quotes is readable.

- Persian and Arabic letters are now drawn upright where the program asks for italic, as in Claude Code's quotes, its recap line and `*emphasis*`. Terminals have no italic font that joins these letters, so italic Persian came out as loose letters in a different font. English text keeps its italic, and colours, bold and dim stay as they were. Piped text gets the same treatment.

## 1.4.6 (2026-11-06)

rtlfix stays out of Claude Code's way.

- On Windows, programs that Claude Code leaves running keep running after it exits, as they do without rtlfix. Before, closing Claude Code also closed anything started from it, such as a long job, a browser or an editor.
- On Windows, closing the terminal lets Claude Code shut down normally instead of stopping it at once.
- On Windows, rtlfix finds the console host in current versions of VS Code and runs a private copy of it, so it holds no files that VS Code or Cursor need for their own updates.
- On Linux and macOS, Ctrl+Z suspends Claude Code to the shell and `fg` brings it back.
- On macOS, Claude Code and Qwen Code get the keyboard. Before, they ran in the background of their terminal and could not read what you typed.

## 1.4.5 (2026-11-01)

Persian lines line up.

- Persian lines now mirror Claude Code's own layout exactly, so paragraphs, list items and wrapped lines share the same right edge. Before, a line that filled the whole width of the terminal sat one column to the right of the others.
- On Windows, a line with a mark such as the tanween in `تقریباً` lines up too. rtlfix now checks once at startup whether the terminal gives such marks a cell of their own, instead of assuming it does.

## 1.4.4 (2026-10-31)

Numbers in front of English words.

- In Persian text, a number in front of English words stays in front of them, so `آدرس 12 E Main St` reads `12 E Main St` instead of `E Main St 12`, and a date reads `10 June 2026`.
- On Windows, where Claude Code has already reordered the line, this happens when the words around the number make it clear, such as `آدرس`, a month, `W` or `GB`. Otherwise the line stays as Claude Code drew it.

## 1.4.3 (2026-10-31)

- On Windows, clicking a letter in Claude Code's prompt puts the cursor on that letter in Persian text too. Before, a click on Persian landed on the mirrored position.

## 1.4.2 (2026-10-31)

Persian sentences that start with an English word.

- A Persian line, list item or table cell that starts with an English word, such as `Python را نصب کنید.`, reads right to left. English sentences with a Persian word, and code, keep their direction.
- On Windows, numbers next to English words land where they belong, for example in `Python 3.12` and `10 June 2026`.
- On Windows, Persian typed after an English word in Claude Code's prompt reads right to left while you type.

## 1.4.1 (2026-10-31)

Fixes for Persian mixed with English in Claude Code on Windows.

- Lines that mix Persian with English, numbers or brackets read in the right order, with brackets facing the right way and numbers such as `95%` kept whole.
- Tables keep their columns, including Persian headers and cells that wrap onto a second line.
- On every platform, a wrapped table cell keeps its direction on the next line, and signs at the edge of an English word stay with it, so `_old_versions`, `C++`, `C#` and `C:\Users\` read as written.

## 1.4.0 (2026-10-31)

macOS support.

- `rtlfix claude`, `rtlfix qwen` and `rtlfix tui` work on macOS, for example in VS Code's terminal, with nothing else to install.
- `rtlfix doctor` checks the setup on macOS.

## 1.3.1 (2026-10-31)

Fixes for Claude Code on Windows.

- Dragging the mouse across several Persian lines selects and copies the text in reading order.
- The first line of a Persian paragraph no longer sometimes shows in the wrong direction.

## 1.3.0 (2026-10-30)

Editing and selecting right-to-left text.

- The left and right arrow keys move through Persian text the way it is shown, so fixing a typo no longer takes the opposite key.
- Mouse clicks and selections on Persian lines land on the character under the pointer.
- On Windows, text copied from Claude Code reaches the clipboard in reading order.
- Typed Persian stays right to left when Claude Code puts a chip such as `[⧉ In file]` in front of it.

## 1.2.2 (2026-10-29)

- Persian lines that start with a one-word English label, such as Claude Code's `※ recap:` or `Note:`, read right to left instead of coming out scrambled.

## 1.2.1 (2026-10-29)

- On Windows, typing a space after Persian text in Claude Code's prompt no longer shifts the text to the left; only the cursor moves.

## 1.2.0 (2026-10-29)

Windows support.

- `rtlfix claude`, `rtlfix qwen` and `rtlfix tui` run natively on Windows 10 (version 1809) and later, in PowerShell, the command prompt or VS Code's terminal.
- Claude Code reorders Persian itself on Windows; rtlfix puts each line back in reading order and draws it as on Linux.
- Persian punctuation such as «،» and «؛» can be typed as usual.
- Works best in VS Code, Cursor and similar editors. In other Windows terminals, Persian half-spaces can shift parts of Claude Code's screen.
- On every platform, a mark on lam-alef, such as the tanvin in «مثلاً», is kept, and nested list markers stay in front of the text.

## 1.1.0 (2026-10-28)

Fixes from testing against real Claude Code and Qwen Code sessions, VS Code's terminal engine and Unicode's own test suite.

- Works with Claude Code's default display: Persian is no longer drawn on the wrong rows when Claude Code starts below earlier output.
- Persian lines stay correct when they scroll away, when the window is resized and when long lines wrap.
- Text order follows the full Unicode bidirectional algorithm and passes all of Unicode's conformance tests.
- Character widths match the terminal exactly, so invisible marks no longer shift a line.
- `rtlfix claude` and `rtlfix qwen` as shortcuts.
- Safer install and uninstall, and clearer error messages.

## 1.0.0 (2026-10-23)

First release. rtlfix shows Persian, Arabic and Hebrew correctly in terminals without right-to-left support, such as VS Code's.

- `rtlfix tui <program>` runs Claude Code, Qwen Code or any other terminal program with letters joined, words in reading order, brackets mirrored and paragraphs aligned to the right.
- `rtlfix "text"` does the same for text in pipes and files.
- `rtlfix demo` shows whether a terminal needs rtlfix, and `rtlfix doctor` checks the setup.
