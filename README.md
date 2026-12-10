# DAJ

A free, open-source assistant for your class files. DAJ sorts them into class folders, finds answers in your own notes, records lectures, and gives feedback on drafts. Its AI runs on your own computer, so your files aren't sent to the cloud unless you choose an optional online model.

[![Watch the DAJ tour](docs/tour.jpg)](https://danieltakesgoodcare-ops.github.io/daj/)

**[▶ Watch the 6-minute tour](https://danieltakesgoodcare-ops.github.io/daj/)** · **[Download for Windows](https://github.com/danieltakesgoodcare-ops/daj/releases/latest)** · **[Join the Discord](https://discord.gg/xYjCWYP59t)** · **[Report a problem or ask for a feature](https://github.com/danieltakesgoodcare-ops/daj/issues)**

This is version 0.1, an early version. It has been tested mostly with made-up files, so check its suggestions.

See [how DAJ was made](#how-daj-was-made) and the [projects and AI models it uses](#credits).

## Get DAJ (Windows)

You need 64-bit Windows 10 or 11 and about 5 GB of free space. A graphics card makes the AI much faster.

1. Download `DAJ-0.1.0-windows.zip` from [the latest release](https://github.com/danieltakesgoodcare-ops/daj/releases/latest). Right-click it and choose **Extract All**. Pick a folder you can keep, such as Documents, not Program Files.
2. In the `DAJ` folder, double-click **Get the AI model**. It downloads the AI once, about 3.3 GB. After that, DAJ works offline.
3. Double-click **DAJ**.

If DAJ opens but says its AI engine didn't start, or Windows mentions a missing `VCRUNTIME140.dll` or `MSVCP140.dll`, install Microsoft's free [Visual C++ Redistributable (x64)](https://aka.ms/vc14/vc_redist.x64.exe), then open DAJ again. Many computers already have it.

Windows may say it doesn't recognize the app, because DAJ isn't signed with a paid certificate. Only continue if you downloaded it from this page.

- The AI starts and stops with DAJ. The first answer takes longer while a model loads. After 5 idle minutes the model is unloaded to free your graphics card.
- Your chats and settings are in the `data` folder inside the `DAJ` folder, and models are in `models`.
- **To remove DAJ,** close it, then delete the `DAJ` folder. Organized files you keep somewhere else stay where they are.

There is no Mac app yet.

## Update DAJ

DAJ never checks the internet for updates. To hear about new versions, press **Watch**, **Custom**, **Releases** at the top of this page.

To update, close DAJ, download the new zip, and extract it. Copy everything inside the new `DAJ` folder into your old one, and choose to replace files. The zip has no chats, settings, or models in it, so yours stay.

## The intro

The first time you open DAJ, a short cartoon plays: the DJ says hi, gets chased by a little bomb, and the burst opens the file manager. It's only a drawing and doesn't touch your files. Press **Skip** or Esc to leave it. Sound is off until you turn it on. If animations are turned off in Windows, DAJ shows a still picture instead. You can replay it, or have it play every time, in Settings and privacy.

## Build the app

Only needed after changing the code. Download and unzip these files, then run `tools\build-windows.ps1`:

- [Electron 45.7.0](https://github.com/electron/electron/releases/tag/v45.7.0): `electron-v45.7.0-win32-x64.zip`
- [llama.cpp b13132](https://github.com/ggml-org/llama.cpp/releases/tag/b13132): `llama-b13132-bin-win-vulkan-x64.zip`
- [whisper.cpp b5907](https://github.com/ggml-org/whisper.cpp/releases/tag/b5907): `whisper-bin-x64.zip`. Put [ggml-small.en-q5_1.bin](https://huggingface.co/ggerganov/whisper.cpp) and [ggml-silero-v6.2.0.bin](https://huggingface.co/ggml-org/whisper-vad) in the same folder.
- [sherpa-onnx v2.0.4](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v2.0.4): `sherpa-onnx-v2.0.4-win-x64-shared-MT-Release.tar.bz2`, and from its [voice models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models), `kokoro-multi-lang-v1_0.tar.bz2`. Unzip both into one folder for `-Voice`.

```
powershell -ExecutionPolicy Bypass -File tools\build-windows.ps1 -Electron <folder> -Llama <folder> -Whisper <folder> -Voice <folder> -Shortcut
```

Then run **Get the AI model** in the new folder. To add other models, put each one in its own folder inside `models`, for example `models\qwen3.5-4b\qwen3.5-4b.gguf`. Models that can see pictures also need their `mmproj.gguf` file there.

Developers can still run `node server.js` (Node.js 22.13 or newer) with LM Studio or Ollama and open http://127.0.0.1:4747.

To post a new version, change `version` in `package.json` and the text in `RELEASE_NOTES.md`, then push a matching tag such as `v0.1.1`. GitHub builds the app and adds it to the Releases page.

## What works in v0.1 (tested)

| Feature | How it behaves |
|---|---|
| Built-in AI | Runs the models in DAJ's own folder. In Settings you can point DAJ at another model server on this computer, such as LM Studio or Ollama. |
| No cloud fallback | The local model setting refuses any address that isn't on your computer. If your local server is off, the message fails with an error and nothing is sent anywhere. |
| Chat | Streams answers from the model you pick. The Stop button cancels. |
| Attach files | PDF, Word (.docx), and plain-text formats (.txt, .md, .csv, .json, .m, .py, .c, .ino, and similar). Files are read on your computer. Click an attached file to see and trim the exact text before sending. Other formats are refused with a message, never guessed at. |
| See exact request | Shows the exact JSON that will go to your local server, including the system prompt and attached text. |
| Document instructions | Attached text is wrapped in FILE markers, and the model is told to treat it as material, not commands. |
| Model council | Optional. Tick two or more of your installed models; each answers separately, one after another. "Compare these answers" runs only when you click it and is labeled as analysis, not a verdict. |
| Chat history | Saved as JSON files in `daj/data/conversations`. Chats survive restarts. Deleting a chat removes only that chat file. After the first answer, the model names the chat after its assignment or topic. Press ✎ to rename it or move it to another class. |
| Classes and projects | Each one keeps its chats, your files, and its examples together. See below. |
| Workspace folder | Pick one folder, or press **Open my organized files**. DAJ shows text, PDF pages, Word text, and photos from that folder beside the chat, read-only. Press **Bigger** for a wider preview. You can attach files that have text. |
| Find files | In chat, searches your own files for parts that fit your question, and attaches the ones you tick. See below. |
| Review a draft | Up to nine AI reviewers give separate feedback, then one writes a report. See below. |
| Obsidian and sharing | Copies organized files to your Obsidian vault, and fills a separate folder you can share. See below. |
| Organize files | Suggests a class or project, type, and name for each file in one folder you pick, then copies the ones you approve. See below. |
| Lectures | Records a class, makes a transcript, and shows related notes. See below. |
| Privacy | The DAJ server listens on 127.0.0.1 only and blocks requests from other websites. |

Run `npm test` to check the organizer, file reading, lectures, iPhone import, search, course pages, draft comparison, and Obsidian copies (it uses temporary folders only). Run `npm run test:app` while DAJ is running to check chat and the local model connection.

## Organize files

Click **Organize files**. To try it safely, choose **Use sample files**, which makes a few made-up class files inside DAJ's `data` folder.

1. **Folders:** pick the folder to organize, where copies go (by default, a `DAJ` folder in Downloads), and the semester. You can also name a reference folder, which DAJ never organizes or changes.
2. **Classes and projects:** add a project by name for anything that isn't a class; its files go in `Projects`. For classes, choose your schedule or syllabus files (PDF, Word, or text), paste the text, or add classes by hand. Check the days and times DAJ found. For an older schedule, type its semester first, and those classes get their own semester folder.
3. **Names:** set a naming rule for each type of file. The default photo rule makes names like `STG-242L8T5-11-22.jpg`.
4. **iPhone photos (optional):** bring in class photos over USB. See below.
5. **Review and copy:** check the suggestions, see every new path, then approve the copies.

Copies go into folders like **Spring Semester - 2027 / STG-242 / Class Photos**.

**How files are matched:** a class code in the filename or folder, a class code near the start of a text, PDF, or Word file, the class name, or a photo taken during class time. Only files with the code in their filename or folder are ticked for you. **Ask AI** sends the names and first lines of unmatched files, and small copies of photos and scanned PDFs (first page), to the AI on your computer. It suggests a class and type, and flags photos that don't look like class material. Its guesses are never ticked for you, so check them.

**Safety:** originals are never moved, renamed, changed, or deleted. Existing files are never overwritten. Each copy is compared with its original and listed in `DAJ_Copy_Log.csv`. Exact duplicates are flagged and left unticked.

**Limits:** up to 2,000 files per scan. PowerPoint and older .doc files can't be read yet, so they're matched by name or folder. iPhone HEIC photos need Windows' HEIF and HEVC extensions from the Microsoft Store. For PDFs, the organizer checks the first two pages. Files over 50 MB aren't read, but can still be organized. Lecture numbers marked "estimate" are counted from the first day of the semester and don't subtract holidays. Files that are only in OneDrive or iCloud are skipped.

## Add files

Press **Add files**, or drop files anywhere on the Organize files screen. DAJ copies them into the folder you're organizing and shows them ready to sort. Dropping files on chat attaches them to your message instead, and dropping one on Review a draft opens it as your draft.

## New files

While DAJ is open, it checks the folder you're organizing every 10 seconds. Once a file has finished arriving (usually within 20 seconds), **Organize files** shows how many are new and the taskbar button lights up. Press **Sort new files** to set the class, type, lecture, topic, and date for just those, then approve the copies as usual. Files that arrived while DAJ was closed show up the next time you open it.

Pick Downloads as the folder if you save email attachments there or send photos with Phone Link. DAJ doesn't connect to your email. To turn this off, untick **Tell me when new files arrive in this folder** in the Folders step.

## Bring in iPhone photos (Windows)

1. Fill in your folders and classes first, with class days and times.
2. Plug the iPhone in with its cable, unlock it, and tap **Trust** or **Allow** if it asks.
3. In **Organize files**, open **iPhone photos**, choose the dates, and press **Look for photos**. DAJ ticks the ones taken during class. You can also show the others and tick those.
4. Press **Copy**. The photos go in a `From iPhone` folder inside the folder you're organizing, and DAJ opens the review step, where its AI can check what's in them.

DAJ only copies. It never changes or deletes anything on the phone, and it remembers what it already copied.

**Limits:** listing photos worked with a real iPhone, but the phone often stopped sharing its photos. Copying is tested only with a folder laid out like one. A phone with thousands of photos can take a few minutes to list. Photos stored only in iCloud aren't on the phone, so DAJ can't see them. Videos are skipped. If photos won't copy, set **Transfer to Mac or PC** to **Keep Originals** in the iPhone's Photos settings.

## Classes and projects

Click a class or project on the left. Its chats show on the left, and its files on the right:

- **My files** are the copies DAJ organized for it.
- **Examples** are files in your reference folder with the class code or name in their file or folder name. If DAJ misses them, pick the folder yourself. DAJ only reads them.

Click a file to see it beside the chat, or press **Open in app** to open it in Word or whatever you normally use. If it opens there, changes you save change that file.

**Ask for a file:** type something like "open my example for lab 2". DAJ looks through file names, then the text inside, and opens the best match. No AI is used, and the file isn't attached until you attach it. If you meant it as a question, press **Ask the AI instead**.

**Older classes:** when you change the semester name, DAJ offers to keep the current classes as older ones. Their files stay where they are, and photos aren't matched to their class times. Each class code can be listed once.

## Find files for a chat

Type your question and press **Find files**. DAJ searches the text of your organized files and workspace folder for matching words, and shows the best passages. Tick the ones you want and attach them. Your reference folder is searched only when it's ticked. Inside a class, its examples are ticked for you. Photos and scans aren't searched, and it reads up to the first 30 pages of each PDF. The first search takes longest.

## Review a draft

1. Paste your draft or choose a file. You can add a word goal, the instructions or rubric, and a sample to compare with.
2. Choose up to nine reviewers. Each is a model plus a focus, such as evidence, clarity, or devil's advocate, so two models can fill all nine places.
3. Read each reviewer's feedback and the final report, save it as a file, or press **Work on it in chat**.

Reviewers give feedback and are told not to rewrite your draft. The matching-wording score is counted by DAJ, not a model: the share of your words that match the sample in runs of six or more, outside quotation marks. It only compares with that one sample. Models make mistakes, and nothing is ever submitted.

## Obsidian and sharing

**Private vault:** choose your vault and DAJ copies organized files into its `DAJ` folder, with an index note for each class and project. It updates when you organize files and when DAJ opens. Recordings are left out, transcripts are included, and text files become `.md` so Obsidian shows them. DAJ rewrites only the marked list in its own index notes, never overwrites your files, and doesn't bring back copies you delete.

**Shared library:** a separate folder for notes and photos you pick one at a time and confirm you may share. Assignments, slides, and recordings can't be added. Photos are redrawn to remove hidden details such as location. DAJ never uploads the folder.

DAJ also makes a web page for the library, `index.html`, with search, classes, and related notes. **Preview the web page** opens it from your computer. The folder is ready for a public GitHub project with GitHub Pages turned on: people can read and search it, but only people you approve can change or delete files. Remember that anything put there is public, and older versions can stay in the project's history after you remove a file.

## Record a lecture

Ask your professor first. Some classes and schools don't allow recording.

1. Open **Lectures**. If class is on now, DAJ picks it from your schedule. Otherwise choose it, or record without a class.
2. Press **Start recording**. You can pause, and use the rest of DAJ while it records. Keep the laptop lid open.
3. Press **Stop and save**. The audio goes in the class's `Lectures` folder with a name like `STG-242L8T5-Lecture-02-12.wav`, and the transcript is saved beside it.
4. Open the lecture to read it, click a time to hear that part, see related notes, or ask DAJ about it.

- Audio is written to disk about once a second. If DAJ or the computer stops, the recording is waiting under Lectures the next time you open DAJ.
- Related notes come from the same class's organized folder. They're matched by shared topic words, date, and lecture number, and DAJ says why each one matched. Your reference folder isn't read.

**Limits:** English only, up to 8 hours, about 115 MB an hour. Transcripts can get names, numbers, and equations wrong, and don't say who is speaking. Photos are matched by date and lecture number, not by what's in them. When you ask DAJ about a lecture, it reads the first 60,000 characters, roughly the first hour.

## Talk to DAJ

*New in the code. It will be in the next download, after 0.1.0.*

- Click **🎤 Talk**, ask your question, then click **Done talking**. Your words appear in the message box so you can fix them before you send. Press Esc to cancel. Questions can be up to two minutes long, in English.
- Click **Read aloud** on any answer to hear it, or turn on **Read answers** to hear each new one. It's off at first, and DAJ never starts reading by itself while a lecture is recording.
- Listening and speaking both happen on your computer. The sound is deleted as soon as it's been used.
- The voice works out how to say names and terms it doesn't know, so some will sound a little off. It can also stumble on long formulas.

## Online models (optional)

*New in the code. It will be in the next download, after 0.1.0.*

DAJ uses the AI on your computer unless you change it. If you want a bigger model, you can add your own key in **Settings and privacy**, **Online models**:

| Service | What you get | Good to know |
|---|---|---|
| [Groq](https://console.groq.com/keys) | Open models, such as OpenAI's gpt-oss, on a free plan with [daily limits](https://console.groq.com/docs/rate-limits) | [Groq says](https://console.groq.com/docs/your-data) it doesn't keep messages by default, except to fix problems or look into misuse |
| [OpenRouter](https://openrouter.ai/settings/keys) | Some free models, with a small [daily allowance](https://openrouter.ai/docs/api/reference/limits). With paid credit, also GPT, Claude, and Gemini. | Free models may keep or learn from what you send. Check your OpenRouter privacy settings. |

- **What you send leaves your computer.** The whole chat goes to the service you picked, with its attached files. DAJ asks first when something hasn't been online yet. Don't send anything private.
- Online models are only for chat. Sorting, photos, draft reviews, the council, and chat names always use the AI on your computer. DAJ also goes back to it every time you open the app.
- You set how many messages a day DAJ may send. The service has its own limits too, and they can change.
- Paid models stay hidden until you turn them on. They spend your OpenRouter credit, so set a spending limit on the key.
- Your key is locked to your Windows account and only sent to the service it's for. Never share it or post it.
- Check each service's age rules and your school's AI rules first.

This was tested with a pretend service, not yet with real keys.

## Not built yet

- Uploading the shared library for you, and letting Discord members add files themselves. For now, they send files to whoever runs the library.
- Connecting to email directly. For now, save attachments to the folder DAJ watches, or drop them on DAJ.
- Encrypted sharing links for files and chats, emailing yourself a file, and due-date reminders.
- Copying new files without asking you first.
- A Mac app, and phone import for Android and Mac.

## How DAJ was made

**Daniel Johnson** came up with DAJ, wrote the original plan, chose the features, and directed every version through prompts, testing, feedback, and reworks. AI tools wrote the code. Getting here took a lot of tries:

1. **The plan:** Daniel worked through the first idea with Google's [Gemini](https://gemini.google.com): a local file assistant that sorts class files, records lectures, and has several AI models review a draft, with a DJ being chased by a bomb as the intro.
2. **Training a model:** he used [Soup](https://github.com/MakazhanAlpamys/Soup) to fine-tune a small Qwen 2.5 model for sorting files. That model isn't in DAJ.
3. **First prototypes:** with OpenAI's [Codex](https://openai.com/codex/), he tried a web page, a Windows app, a setup inside LM Studio's [Bionic](https://lmstudio.ai/docs/bionic/quick-start), and an add-on for [LibreChat](https://github.com/LibreChat-AI/LibreChat). These shaped the form for each file, the copy-only rules, and the idea of chat beside your files.
4. **App builders:** he tried versions of the idea in [Base44](https://base44.com), [Dyad](https://www.dyad.sh), [Lovable](https://lovable.dev), [Blink](https://blink.new), [Freebuff](https://freebuff.com), and [Google AI Studio](https://aistudio.google.com).
5. **The starting point for this app:** [Perplexity Computer](https://www.perplexity.ai/computer) built the first DAJ v0.1, based on the Lovable chat page. It had local chat, text attachments, the model council, and a read-only folder view.
6. **This app:** Claude (Opus 5.5), in [Claude Code](https://claude.com/claude-code), built on that v0.1. It added the organizer, PDF and photo reading, built-in AI, lectures, draft reviews, Obsidian copies, class pages, and the DJ intro, and packed it all into one Windows app. It also made the tests, instructions, and tour video.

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
| [PDF.js](https://github.com/mozilla/pdf.js) 6.5.438 | Mozilla and contributors | Reads PDFs | Apache 2.0 |
| [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) 82M v1.0 | hexgrad | The voice that reads answers aloud | Apache 2.0 |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 2.0.4 | The k2-fsa team | Runs the voice | Apache 2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Microsoft | Used by sherpa-onnx | MIT |

**AI models**

| Model | Made by | How it's used | License |
|---|---|---|---|
| [Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B) | Qwen team, Alibaba | The default model, downloaded by **Get the AI model** from [Ollama](https://github.com/ollama/ollama)'s library | Apache 2.0 |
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

Talk to DAJ was inspired by [@benkimball.ai](https://www.instagram.com/reel/DgwXEErOulS/)'s post about OpenJarvis. The online models option came from posts by [@nick_saraev](https://www.instagram.com/reel/Dgb8TzBvQtt/), [@tiberiu.ai](https://www.instagram.com/reel/Dgt-A6bOLnd/), and [@benkimball.ai](https://www.instagram.com/reel/DgMZbHPBOPa/).

**Works with or inspired by:** DAJ can copy files to [Obsidian](https://obsidian.md) and use models from [LM Studio](https://lmstudio.ai) or Ollama. The DJ intro was inspired by the game Jetpack Joyride, but uses its own drawings.

DAJ's own code uses the [MIT license](LICENSE). The full license texts for the parts inside the app come with the download.
