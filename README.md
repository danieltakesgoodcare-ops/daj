# DAJ

A free, open-source assistant for your class files. DAJ sorts them into class folders, finds answers in your own notes, records lectures, and gives feedback on drafts. Its AI runs on your own computer, so your files aren't sent to the cloud unless you choose an optional online model.

[![Watch what's new in DAJ](docs/updates/0.10.0.jpg)](https://danieltakesgoodcare-ops.github.io/daj/)

**[▶ Watch what's new this week, and everything DAJ can do](https://danieltakesgoodcare-ops.github.io/daj/)** · **[Download (Windows, Mac, Linux and Chromebook)](https://github.com/danieltakesgoodcare-ops/daj/releases/latest)** · **[Join the Discord](https://discord.gg/xYjCWYP59t)** · **[Report a problem or ask for a feature](https://github.com/danieltakesgoodcare-ops/daj/issues)**

This is version 0.11, an early version. It has been tested mostly with made-up files, so check its suggestions.

See [how DAJ was made](#how-daj-was-made) and the [projects and AI models it uses](#credits).

**A preview: [DAJ on a home server](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/home-server.md).** Have a NAS or an old computer with Docker? DAJ runs there day and night, and you use it from the browser of any device. [Watch it, 1 minute](https://danieltakesgoodcare-ops.github.io/daj/).

**New: [DAJ in your browser](https://danieltakesgoodcare-ops.github.io/daj/web.html).** Pick a course and ask. The answers come from homework, notes, slides and code that students shared, with the sources under each one. Nothing to install. [How it works](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/library.md).

**New: [Paste Ready](https://danieltakesgoodcare-ops.github.io/daj/paste.html).** Paste an answer from ChatGPT, Gemini, Perplexity or another AI, and copy it into Word with equations you can click and edit, real tables and real headings. One page, no account, and nothing you paste leaves it. [Code](https://github.com/danieltakesgoodcare-ops/daj/tree/main/tools/paste-page).

**Works with [Strike Notes](https://danieltakesgoodcare-ops.github.io/strike-notes/about.html)**, my free notes app for pen and tablet: open files and answers from DAJ and write on them. More of my projects: [Nap Desk](https://danieltakesgoodcare-ops.github.io/napdesk/) keeps work going on local AI, and [what I built with AI in 2026](https://github.com/danieltakesgoodcare-ops/ai-lab-2026).

## Two ways to use it

**No home lab? Start here.** Get DAJ for [Windows](#get-daj-windows), [Mac](#get-daj-mac-preview), or [Linux and Chromebook](#get-daj-linux-and-chromebook-preview). Everything runs on your own computer. Or [ask the shared classes in your browser](https://danieltakesgoodcare-ops.github.io/daj/web.html), with nothing to install.

**Got a home lab? Start here.** DAJ can run on your NAS or an old computer with Docker, day and night, and you open it from any device, also with your laptop closed. [What you can add](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/home-server.md).

## How it all fits together

1. **Files in:** DAJ watches your Downloads and notes folders and sorts each new file into a folder for its class, named the same way every time.
2. **Ask your own notes:** every class has a chat that reads that class's files, with small numbers that open the exact part of the file an answer matches. **🗂 All classes** reads a whole semester, and **🌐 General inquiries** reads everything.
3. **Today:** DAJ opens on what to do next, from your due dates, flashcards, weak spots and class times. **📅 Semester** shows every week and class on one page, which weeks are heavy, and when to start each exam and project. **🎓 Work it out with me** takes you through a problem one step at a time.
4. **Studio:** each class makes study guides, flashcards, quizzes, practice exams, linked notes, mind maps, diagrams, slide decks, infographics, tables, reports, and audio and video overviews from its own files.
   **🎞 Animated explainer** teaches a topic in moving pictures: formulas, graphs, circuits, waves, sorting and more. The AI writes the script, and DAJ draws it and checks the math.
   **📑 Paper plan** shows how finished papers for a class are laid out and which sources they used, and starts your own outline in Word.
   **🃏 Flashcards due** brings each card, and each quiz question you missed, back just before you'd forget it.
5. **Due dates:** DAJ reads them from Halo or Canvas and sends them to iCloud Calendar, with Apple Reminders on your iPhone through a Shortcut, and alerts 1 week and 1 day before. Check one off when you hand it in (Halo's "Submitted" does it for you) and it comes off your planners too. Participation is one item for all classes.
6. **Your phone and tablet:** scan pages like with a scanner app (DAJ finds the edges, and the PDF can be searched), record lectures with the phone's microphone, and ask DAJ, from one page on your Home Screen. With a home server it works while the laptop is closed. [How to set it up](docs/guide.md#your-phone-and-tablet).
7. **Share a class with one link,** like a NotebookLM link: classmates read the files in DAJ and ask about them. [How it works, step by step](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/share-a-class.md). You can also send a study pack, or share your NotebookLM notebooks and Perplexity projects, instead of slides and other people's work.
8. **Examples from older students:** put an upperclassman's notes in a folder, sort it by year and class, and add it in **Organize files** as a reference folder. Then add a project, such as "EE upper division examples", and pick that folder for its examples. Its chat reads every file in it, DAJ never changes them, and the files stay private.

**Into your lab report:** copy an answer into Word, or save it as a Word file, and its formulas are real Word equations you can click and change.

All of it runs on your computer for free. Online AI models are optional.

## Get DAJ (Windows)

You need 64-bit Windows 10 or 11 and about 6 GB of free space. A graphics card makes the AI much faster, but you don't need one.

1. Download the zip that ends in `windows.zip` from [the latest release](https://github.com/danieltakesgoodcare-ops/daj/releases/latest). Right-click it and choose **Extract All**. Pick a folder you can keep, such as Documents, not Program Files.
2. Double-click **DAJ**, then press **Download** on its first page. That gets the AI, about 3.3 GB, once. After that, DAJ works offline.

If DAJ opens but says its AI engine didn't start, or Windows mentions a missing `VCRUNTIME140.dll` or `MSVCP140.dll`, install Microsoft's free [Visual C++ Redistributable (x64)](https://aka.ms/vc14/vc_redist.x64.exe), then open DAJ again. Many computers already have it.

If Windows shows a blue "Windows protected your PC" screen, click **More info**, then **Run anyway**. It shows up because DAJ isn't signed with a paid certificate. Only continue if you downloaded DAJ from this page.

- The AI starts and stops with DAJ. The first answer takes longer while a model loads. After 5 idle minutes the model is unloaded to free your graphics card.
- Your chats and settings are in the `data` folder inside the `DAJ` folder, and models are in `models`.
- **To remove DAJ,** close it, then delete the `DAJ` folder. Organized files you keep somewhere else stay where they are.

## Get DAJ (Mac, preview)

For Macs with Apple silicon (M1 or newer), with about 6 GB of free space. The Mac version is new and hasn't been tried on a real Mac by us yet, so please tell us on Discord how it goes.

1. Download `DAJ-<version>-mac.zip` from [the latest release](https://github.com/danieltakesgoodcare-ops/daj/releases/latest) and open it. Drag **DAJ** into your Applications folder.
2. Open **DAJ** from Applications. DAJ isn't signed by Apple, so the Mac blocks it the first time: click **Done**, open **System Settings**, then **Privacy & Security**, scroll down to the message about DAJ and click **Open Anyway**. On macOS 14 or older, right-click **DAJ** instead, choose **Open**, then **Open** again. If it says DAJ "is damaged", open Terminal and run `xattr -cr /Applications/DAJ.app`, then open it again.
3. Press **Download** on DAJ's first page. That gets the AI, about 3.3 GB, once.

On a Mac, your chats, settings and models are in your home folder under `Library/Application Support/DAJ`. The Mac version doesn't update itself yet: when there's a new version, a banner links to the download.

## Get DAJ (Linux and Chromebook, preview)

For 64-bit computers with an Intel or AMD processor, with at least 8 GB of memory and about 6 GB of free space. Chromebooks with an ARM processor (MediaTek or Qualcomm) can't run it yet. The Linux version is new, so please tell us on Discord how it goes.

**On a Chromebook,** follow [the Chromebook guide](docs/chromebook.md). It's a few clicks.

**On Debian or Ubuntu,** download `DAJ-<version>-linux.deb` from [the latest release](https://github.com/danieltakesgoodcare-ops/daj/releases/latest) and open it to install it (or run `sudo apt install ./DAJ-<version>-linux.deb`). Then open DAJ from your apps and press **Download** on its first page to get the AI, about 3.3 GB, once.

**On other Linux,** download `DAJ-<version>-linux.AppImage`, right-click it, open **Properties**, and allow it to run as a program. Double-click it, then press **Download** on DAJ's first page to get the AI, about 3.3 GB, once. If it won't open, install your system's `fuse` package, or use the .deb.

- Your chats, settings and models are in your home folder under `.config/DAJ`.
- DAJ updates its own code by itself, as on Windows. The updates are kept in `.config/DAJ/app`, because the installed copy can't be changed. When a release changes the AI programs, a banner links to the new download instead.
- Features that save a password or key (Google sign-in, online models, iCloud Calendar) need a key store such as GNOME Keyring. Without one, as on a Chromebook, they stay off and everything else works.
- iPhone photos (HEIC) can't be opened on Linux yet. Set the iPhone camera to **Most Compatible**, or send them as JPEG.
- **To remove DAJ,** uninstall it from your apps (or delete the AppImage). To remove your data too, delete `.config/DAJ`.

## Extras for a home server (optional)

Nobody needs one to use DAJ. If you have one, [here's what you can add](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/home-server.md).

### DAJ on a home server (preview)

Have a NAS or an old computer with Docker? DAJ can run there day and night, and you use it from the browser of any device. [How to set it up](docs/guide.md#daj-on-a-home-server).

## Update DAJ

From version 0.2.5, DAJ updates itself. Every few hours it asks GitHub whether there's a newer DAJ. If there is, it downloads only DAJ's own code (a few megabytes), checks it against the checksum posted with the release, and puts it in when you close DAJ. A banner offers **Restart now** if you want it sooner. Your chats, settings, models and files are never touched. Checking sends nothing about you. To turn it off, open **Settings and privacy** and untick **Keep DAJ up to date by itself**; **Check now** checks right away.

When a release also changes the AI programs inside DAJ, the banner says so and links to the full download instead.

To update by hand, or from a version before 0.2.5: close DAJ, download the new zip, and extract it. Copy everything inside the new `DAJ` folder into your old one, and choose to replace files. The zip has no chats, settings, or models in it, so yours stay.

## Full guide

[The full guide](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/guide.md) covers every feature: organizing files, class pages, the Studio, study packs, Halo and Canvas due dates, lectures, draft reviews, more AI models, and building DAJ from the code.

## How DAJ was made

**Daniel Johnson** came up with DAJ, wrote the original plan, chose the features, and directed every version through prompts, testing, feedback, and reworks. AI tools wrote the code. Getting here took a lot of tries:

1. **The plan:** Daniel worked through the first idea with Google's [Gemini](https://gemini.google.com): a local file assistant that sorts class files, records lectures, and has several AI models review a draft, with a DJ being chased by a bomb as the intro.
2. **Training a model:** he used [Soup](https://github.com/MakazhanAlpamys/Soup) to fine-tune a small Qwen 2.5 model for sorting files. That model isn't in DAJ.
3. **First prototypes:** with OpenAI's [Codex](https://openai.com/codex/), he tried a web page, a Windows app, a setup inside LM Studio's [Bionic](https://lmstudio.ai/docs/bionic/quick-start), and an add-on for [LibreChat](https://github.com/LibreChat-AI/LibreChat). These shaped the form for each file, the copy-only rules, and the idea of chat beside your files.
4. **App builders:** he tried versions of the idea in [Base44](https://base44.com), [Dyad](https://www.dyad.sh), [Lovable](https://lovable.dev), [Blink](https://blink.new), [Freebuff](https://freebuff.com), and [Google AI Studio](https://aistudio.google.com).
5. **The starting point for this app:** [Perplexity Computer](https://www.perplexity.ai/computer) built the first DAJ v0.1, based on the Lovable chat page. It had local chat, text attachments, the model council, and a read-only folder view.
6. **This app:** Claude (Opus 5.5), in [Claude Code](https://claude.com/claude-code), built on that v0.1. It added the organizer, PDF and photo reading, built-in AI, lectures, draft reviews, class pages, and the DJ intro, and packed it all into one Windows app. It also made the tests, instructions, and tour video.

## Credits

DAJ stands on other people's work. Thank you to everyone who made these projects, tools, and posts. Being listed here doesn't mean they worked with Daniel or endorse DAJ.

**Inside the app**

| Project | Made by | What it does in DAJ | License |
|---|---|---|---|
| [Electron](https://github.com/electron/electron) 45.7.0 | OpenJS Foundation and Electron contributors | The app window. It includes Chromium and Node.js. | MIT |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) b13132 | Georgi Gerganov and the ggml authors | Runs the AI models on your computer | MIT |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) b5907 | Georgi Gerganov and the ggml authors | Turns lectures and spoken questions into text | MIT |
| [Whisper](https://github.com/openai/whisper) small.en | OpenAI | The speech-to-text model | MIT |
| [Silero VAD](https://github.com/snakers4/silero-vad) 6.2.0 | Silero Team | Finds the parts of a recording with speech | MIT |
| [ngspice](https://ngspice.sourceforge.io/), compiled by [eecircuit-engine](https://github.com/eelab-dev/EEcircuit-engine) 1.9.0 | The ngspice team, and EElab.dev | Simulates circuits | Modified BSD, with parts under LGPL, MPL and MIT; MIT |
| [KaTeX](https://github.com/KaTeX/KaTeX) 0.19.1 | Khan Academy and contributors | Typesets formulas | MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) 6.5.438 | Mozilla and contributors | Reads PDFs | Apache 2.0 |
| [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) 82M v1.0 | hexgrad | The voice that reads answers aloud | Apache 2.0 |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 2.0.4 | The k2-fsa team | Runs the voice | Apache 2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Microsoft | Used by sherpa-onnx | MIT |
| [FSRS](https://github.com/open-spaced-repetition/fsrs4anki) 5 | Jarrett Ye and the open-spaced-repetition contributors | Decides when each flashcard comes back. DAJ uses its published formulas and standard settings. | MIT |

**AI models**

| Model | Made by | How it's used | License |
|---|---|---|---|
| [Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B) | Qwen team, Alibaba | The default model, downloaded on DAJ's first page from [Ollama](https://github.com/ollama/ollama)'s library | Apache 2.0 |
| [Gemma 4 12B](https://huggingface.co/google/gemma-4-12B-it) | Google DeepMind | An optional second model, used in testing and in the tour. It isn't included in the download. | Apache 2.0 |

**The tour video**

- [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad (Apache 2.0) is the narrator's voice.
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) by the k2-fsa team (Apache 2.0) runs it.

**Tools used along the way**

None of these run inside DAJ today. Code from Perplexity Computer's v0.1 is still part of the app.

| Tool | Made by | What it was used for |
|---|---|---|
| Gemini and Google AI Studio | Google | Planning, and a prototype |
| [Soup](https://github.com/MakazhanAlpamys/Soup) (Apache 2.0) | Alpamys Makazhan | Fine-tuning a test model |
| ChatGPT and Codex | OpenAI | Early prototypes and the project brief |
| LM Studio and Bionic | LM Studio | Testing local models, and the idea for the layout |
| [LibreChat](https://github.com/LibreChat-AI/LibreChat) (MIT) | LibreChat contributors | The app an earlier add-on was designed for |
| [Dyad](https://github.com/dyad-sh/dyad) | Dyad and contributors | Trying to build the app |
| Base44, Lovable, Blink, and Freebuff | Their own teams | Prototypes |
| Perplexity Computer | Perplexity | The first DAJ v0.1 |
| Claude Code | Anthropic | This app |

**Posts saved during the research**

Thanks to the people sharing AI tools and tips on Instagram: [@alex.nex.tech](https://www.instagram.com/reel/Dgq9fI7Ie9U/) (a post about Soup), [@aziskig](https://www.instagram.com/p/DgtNleCE2x4/), [@stilesai](https://www.instagram.com/reel/DgaPiT5BgbB/), [@studyingwithjake](https://www.instagram.com/reel/DgtXpHgtzPy/), [@aadit.yaai](https://www.instagram.com/reel/Dgr-mIqiVeq/), [@ai_vanta_ai](https://www.instagram.com/reel/DgteMXqIa2A/), [@andrew.collins.ai](https://www.instagram.com/reel/DguVAnTMuHO/), [@maxtalkstech_](https://www.instagram.com/p/DeNzwjAs-MS/), [@rahul_codes](https://www.instagram.com/p/DeNzxAuMa96/), [@lindseysznn](https://www.instagram.com/reel/DgskHmKhTjK/), [@polyai57](https://www.instagram.com/p/DgskCu0MOUu/), [@perplexity](https://www.instagram.com/p/DcU3HEjAxFU/), [@lovable.dev](https://www.instagram.com/p/DgfVxzmg3Mk/), [@freebuffhq](https://www.instagram.com/p/Dgjc9efALi2/), [@superappai](https://www.instagram.com/p/Df1yB39g0MA/), and [@workshopai_](https://www.instagram.com/p/DgplqtigdtP/).

Talk to DAJ was inspired by [@benkimball.ai](https://www.instagram.com/reel/DgwXEErOulS/)'s post about OpenJarvis. Linked notes was inspired by [@algorithmswithpeter](https://www.instagram.com/p/DgvNHtFOpHR/)'s post about Obsidian. The online models option came from posts by [@nick_saraev](https://www.instagram.com/reel/Dgb8TzBvQtt/), [@tiberiu.ai](https://www.instagram.com/reel/Dgt-A6bOLnd/), and [@benkimball.ai](https://www.instagram.com/reel/DgMZbHPBOPa/).

**Works with or inspired by:** DAJ can use models from [LM Studio](https://lmstudio.ai) or Ollama. The Animated explainer was inspired by [3Blue1Brown](https://www.3blue1brown.com)'s way of showing math, but uses its own drawings. The DJ intro was inspired by the game Jetpack Joyride, but uses its own drawings.

DAJ's own code uses the [MIT license](LICENSE). The full license texts for the parts inside the app come with the download.
