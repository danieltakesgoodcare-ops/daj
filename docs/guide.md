# DAJ: the full guide

How each part of DAJ works. To download it, or for the short version, see the [main page](https://github.com/danieltakesgoodcare-ops/daj).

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

Then open DAJ in the new folder and press **Download** on its first page. To add other models, put each one in its own folder inside `models`, for example `models\qwen3.5-4b\qwen3.5-4b.gguf`. Models that can see pictures also need their `mmproj.gguf` file there.

Developers can still run `node server.js` (Node.js 22.13 or newer) with LM Studio or Ollama and open http://127.0.0.1:4747.

To post a new version, change `version` in `package.json` and the text in `RELEASE_NOTES.md`, then push a matching tag such as `v0.2.2`. GitHub builds the app and adds it to the Releases page.

## What works (tested)

| Feature | How it behaves |
|---|---|
| Built-in AI | Runs the models in DAJ's own folder. In Settings you can point DAJ at another model server on this computer, such as LM Studio or Ollama. |
| No cloud fallback | The local model setting refuses any address that isn't on your computer. If your local server is off, the message fails with an error and nothing is sent anywhere. |
| Chat | Streams answers from the model you pick. The Stop button cancels. |
| Attach files | PDF, Word, PowerPoint (with speaker notes), Excel, MATLAB live scripts, code and plain text (.txt, .md, .csv, .m, .py, .c, .ino, and similar), and pictures, including iPhone photos. Files are read on your computer. Click an attached file to see and trim the exact text before sending. Pictures are shrunk first and need a model that can see, such as the built-in one. Recordings, videos, and program files such as Multisim or NI files can't be attached; use Lectures for recordings. |
| See exact request | Shows the exact JSON that will go to your local server, including the system prompt and attached text. |
| Document instructions | Attached text is wrapped in FILE markers, and the model is told to treat it as material, not commands. |
| Model council | Optional. Tick two or more of your installed models; each answers separately, one after another. "Compare these answers" runs only when you click it and is labeled as analysis, not a verdict. |
| Chat history | Saved as JSON files in `daj/data/conversations`. Chats survive restarts. Deleting a chat removes only that chat file. After the first answer, the model names the chat after its assignment or topic. Press ✎ to rename it or move it to another class. |
| Classes and projects | Each one keeps its chats, your files, and its examples together, and its chats read the parts of those files that fit each question. Each semester also has an **All classes** chat. Due dates from Halo or Canvas show on each class page and in its chats. See below. |
| Semester | Every week and class on one page, the heavy weeks, and when to start each exam and project. See below. |
| Workspace folder | Pick one folder, or press **Open my organized files**. DAJ shows text, PDF pages, Word text, and photos from that folder beside the chat, read-only. Press **Bigger** for a wider preview. You can attach files that have text. |
| Find files | In chat, searches your own files for parts that fit your question, and attaches the ones you tick. See below. |
| Review a draft | Up to nine AI reviewers give separate feedback, then one writes a report. See below. |
| Organize files | Suggests a class or project, type, and name for each file in one folder you pick, then copies the ones you approve. See below. |
| Lectures | Records a class, makes a transcript, and shows related notes. See below. |
| Privacy | The DAJ server listens on 127.0.0.1 only and blocks requests from other websites. The only school sites it reads are Halo, once you connect it, and calendar links you add, such as Canvas's Calendar Feed. |

Run `npm test` to check the organizer, file reading, lectures, search, course pages, due dates, and draft comparison (it uses temporary folders only). Run `npm run test:app` while DAJ is running to check chat and the local model connection.

## Organize files

Click **Organize files**.

1. **Folders:** pick the folder to organize, add more folders if you want, where copies go (by default, a `DAJ` folder in Downloads), and the semester. You can also name reference folders, such as past semesters or a classmate's examples, which DAJ never organizes or changes. Choose whether each class folder holds a folder for each week (Week 1, Week 2…) or for each type of file. If you already have class folders, choose the folder that holds them: DAJ uses them when they're named with the class code in any spelling, the class name, or a nickname from step 2 (**Also called**), and files go into the folders already inside them. Step 4 shows the folder for each file before anything is copied, and you can pick another.
2. **Classes and projects:** add a project by name for anything that isn't a class; its files go in `Projects`. For classes, choose your schedule or syllabus files (PDF, Word, or text), paste the text, or add classes by hand. Check the days and times DAJ found. If a schedule covers several semesters, DAJ asks which ones you want and fills in the semester dates. Classes from another semester get their own semester folder. In **Also called**, add nicknames you use for a class, such as DOE, so files and folders with that name match it.
3. **Names:** set a naming rule for each type of file. The default photo rule makes names like `STG-242L8T5-11-22.jpg`.
4. **Review and copy:** check the suggestions, see every new path, then approve the copies.

Copies go into folders like **Spring Semester - 2027 / STG-242 / Class Photos**.

**Engineering files:** files from MATLAB and Simulink, Multisim, SolidWorks and other CAD programs, LabVIEW, AutoCAD, LTspice, KiCad, Arduino, Mathcad, ANSYS and code go in each class's **Engineering Files** folder, with their names unchanged, because MATLAB functions, SolidWorks assemblies and LabVIEW projects find their files by name. DAJ reads the ones with text inside (MATLAB code and live scripts, Simulink block names, Mathcad Prime, LabVIEW projects, KiCad, netlists, code) so class chats can use them. The rest (SolidWorks parts, Multisim circuits, LabVIEW VIs, drawings) are sorted and listed by name, and **Open in app** opens them in their own program.

**How files are matched:** a class code or nickname in the filename or folder, a class code near the start of a text, PDF, or Word file, the class name, or a photo taken during class time. Only files with the code or nickname in their filename or folder are ticked for you. **Ask AI** sends the names and first lines of unmatched files, and small copies of photos and scanned PDFs (first page), to the AI on your computer. It suggests a class and type, and flags photos that don't look like class material. Its guesses are never ticked for you, so check them.

**Safety:** originals are never moved, renamed, changed, or deleted. Existing files are never overwritten. Each copy is compared with its original and listed in `DAJ_Copy_Log.csv` in DAJ's `data` folder, not in your folders. Exact duplicates are flagged and left unticked.

**Limits:** up to 2,000 files per scan. Folders that hold an app or a code project are skipped. To sort one, choose it as the folder to organize. PowerPoint and older .doc files can't be read yet, so they're matched by name or folder. iPhone HEIC photos need Windows' HEIF and HEVC extensions from the Microsoft Store. For PDFs, the organizer checks the first two pages. Files over 50 MB aren't read, but can still be organized. Lecture numbers marked "estimate" are counted from the first day of the semester and don't subtract holidays. Files that are only in OneDrive or iCloud are skipped.

## Add files

Press **Add files**, or drop files anywhere on the Organize files screen. DAJ copies them into the first folder you're organizing and shows them ready to sort. Dropping files on chat attaches them to your message instead, and dropping one on Review a draft opens it as your draft.

## New files

While DAJ is open, it checks the folders you're organizing about every 10 seconds. Once a file has finished arriving (usually within 20 seconds), **Organize files** shows how many are new and the taskbar button lights up. Press **Sort new files** to set the class, type, lecture, topic, and date for just those, then approve the copies as usual. Files that arrived while DAJ was closed show up the next time you open it.

**Sort new files by themselves:** tick this in step 1 and DAJ copies a new file on its own when it's sure of the class: the class code or a nickname is in the file or folder name, or it's a photo taken during that class. This suits the folder Phone Link saves your phone's photos to: add it as another folder to organize. Everything else waits for you to check it.

Apps and installers are always left alone, so it's safe to organize Downloads: programs, app packages, and zips named like installers (such as `setup-x64.zip` or `DAJ-0.2.1-windows.zip`).

Pick Downloads as the folder if you save email attachments there or send photos with Phone Link. DAJ doesn't connect to your email. To turn this off, untick **Tell me when new files arrive in these folders** in the Folders step.

## Notes from Squid, Notability, Google Drive, or OneDrive

DAJ can organize any folder that syncs to this computer. It doesn't sign in to your cloud account.

1. Install your cloud's app, such as Google Drive for desktop, and let the files sync to this computer.
2. In **Organize files**, step 1, press **Add another folder** and choose the folder with your notes.

For [Squid](https://squidnotes.com), choose the folder where it exports PDFs. DAJ skips Squid's own `.squidnote` backups, because only Squid can open them. Handwritten notes have no text inside, so name the note or its folder after the class, or use **Ask AI**. Attach a note in chat and DAJ reads the handwriting, and searches it from then on. To keep these notes together, make a folder called `My Squid notes` inside a class folder. DAJ then puts that class's Squid notes there and keeps their names.

For [Notability](https://notability.com), turn on its auto-backup, since Notability has no other way for apps to reach your notes:
1. In Notability, open **Settings**, then **Auto-backup**, and pick Google Drive, OneDrive, Dropbox or Box.
2. Set the format to **PDF** (or **RTF** for typed notes), and choose the subjects to back up. Notability puts them in a `Notability` folder, with a folder for each subject.
3. Let that cloud's app sync the `Notability` folder to this computer, then add it in **Organize files**, step 1.

Name each subject after its class, such as `Linear Algebra` or `STG-242`, and DAJ is sure of the class from the folder alone. Notes backed up in Notability's own `.note` format are skipped, because only Notability can open them, and DAJ tells you how many. To keep these notes together with their own names, make a folder called `My Notability notes` (or `Notability`) inside a class folder. When Notability backs up a note again without changes, DAJ doesn't copy it twice. When you've written more in it, the new version is saved beside the old one, because DAJ never overwrites a file.

**Keep a copy in Google Drive (for Perplexity and NotebookLM):** press **Connect Google Drive** in **Organize files**, step 1. You sign in on Google's own page in your browser, once, and DAJ uploads your organized files to a `DAJ School Folders` folder in your Drive by itself, with the same folders. DAJ can only see the files it put there. Or, if you have Google Drive for desktop, fill in **Also keep a copy in** with a folder inside Google Drive, such as `My Drive\DAJ School Folders`. DAJ copies every organized file there too, with the same semester and class folders, after each sort and every 30 minutes. Recordings and videos are left out, because their transcripts are copied. DAJ never deletes or overwrites anything there.

Then link each class once:
- **Perplexity:** connect Google Drive under Settings, Connectors, then in each class's project add that class's Drive folder. Perplexity keeps Drive files it syncs up to date.
- **NotebookLM:** in each class's notebook, add sources from Google Drive and pick the class folder's files. NotebookLM keeps Google Docs, Sheets and Slides up to date by itself; PDFs and new files have to be added again.

If you change a note after DAJ copied it, press **Scan again**. The new version is saved beside the old one, because DAJ never overwrites a file.

## Classes and projects

Click a class or project on the left. Its chats show on the left, and its files on the right:

- **My files** are the copies DAJ organized for it.
- **Examples** are files in your reference folders with the class code, name, or a nickname in their file or folder name. If DAJ misses them, pick the folder yourself. DAJ only reads them.
- **Copy examples into class folders** (in **Organize files**, step 4) copies each class's examples into an `Examples` folder inside that class, keeping their folders. Your originals stay where they are, recordings and videos are left out, and nothing is overwritten. Run it again any time; only new files are copied.

Click a file to see it beside the chat, or press **Open in app** to open it in Word or whatever you normally use. If it opens there, changes you save change that file.

**Chats read the class's files:** when you ask something in a class chat, DAJ searches the text of that class's files on your computer and sends the parts that fit your question, plus the names of all its files, with your message. Under your question it lists the files it read; click one to see it. Photos and recordings have no text to search, so only their names are sent. A scanned or handwritten PDF is searched once you've attached it in any chat, because DAJ keeps what it read. The first question in a class takes longer while DAJ reads the files; after that it remembers them. Press **📚 Class files on** to turn this off.

**Numbers that open your files:** a small number after a sentence means DAJ found that sentence in the class files or attachments it gave the AI. Press it, and the file opens beside the chat with that part marked in yellow; a PDF opens on the right page. Point at a number to read the part first. DAJ adds these itself, by comparing words, figures and units, so the AI can't make one up. A sentence with no number wasn't found in what DAJ read: it may be general knowledge, the AI's own working, or a mistake, so check it. DAJ compares words, not meaning, so it can miss a sentence that was reworded a lot, and a number isn't proof that an answer is right. On a scan, it opens the page without the yellow mark.

**Semester menu:** pick a semester in the **Semester** menu above your classes to see that semester's classes and its **🗂 All classes** chat. To add older classes, add them in **Organize files**, step 2, and type their semester.

**All classes:** each semester has an **🗂 All classes** chat at the top of its list, for questions about the whole semester. It reads the files of every class in it.

**General inquiries:** the **🌐 General inquiries** chat at the very top reads everything: every class from every semester, your projects, your reference folders, and all your due dates. Use it for questions that cross classes, such as "where did I learn Fourier series?"

**Studio:** each class page has a **Studio** with **🎧 Audio overview**, **🎬 Video overview**, **🎞 Animated explainer**, **📘 Study guide**, **🃏 Flashcards**, **❓ Quiz**, **🎯 Practice exam**, **🔗 Linked notes**, **🗺️ Mind map**, **🔀 Diagram**, **📽️ Slide deck**, **🖼️ Infographic**, **📊 Data table** and **📄 Report**. They're made from that class's files by the AI on your computer. Type a topic, such as "trusses", or leave it empty and DAJ reads a little of every file in the class. Flashcards flip, the quiz keeps score and explains each answer, mind map branches fold, and a diagram shows what leads to what, step by step, with yes-or-no branches (click a step to read about it). Each one can be saved as a file (Word, PowerPoint, Excel, PDF, a picture or a video) in the class's `Study tools` folder. A video overview is the slides with DAJ's voice.

**Animated explainer:** a short lesson in moving pictures. The AI writes a script and picks a picture for each idea, and DAJ draws it: formulas that change step by step, graphs, circuits, waves, arrows, matrices, sorting, binary, chemical equations, timelines, bars and more. DAJ works out every answer itself, checks each step of a solution with numbers, and leaves out what doesn't add up. It also compares the numbers the AI mentions with your files: a value that slipped by a power of ten is put right, and a sentence with a number DAJ can't back up is left out. The line under the lesson says how much it checked. Making one takes 10 to 45 seconds on our laptop, and about a minute without its graphics card. Space plays and pauses, the left and right arrows change the scene, **C** turns captions on and off, and **F** is full screen. **Tall** makes it fit a phone, and you can pick the style: Night, Paper or Chalkboard. Save it as a video, Word or PDF. The words still come from an AI, so check anything important against your files.

**Today:** the first screen lists up to five things worth doing now, each with its reason: work that's due, a test coming up, flashcards that are ready, a topic you scored low on, or a warm-up before class. Simple rules pick them, not an AI. It also shows what's due in the next two weeks and how many days in a row you've studied. An exam or project that's still a while away shows up on the day you should start it.

**Semester:** press **📅 Semester** on the left to see the whole semester at once: a row for each week, a column for each class, and a bar for how full each week is.

- **Heaviest weeks** says why a week is heavy, which two exams are close together, and which quiet week before it you can use to get ahead.
- **Start now** lists the exams and projects whose start day has come. DAJ plans about 10 days for an exam, 14 for a final exam, a project or a paper, and 21 for a final project. It adds 4 days for each other big thing that's due just before, up to 8.
- **Click a week** for its list, and check things off there.
- **Add start days to my calendar** saves a calendar file with one all-day event for each start day still ahead. Open it to add them to Apple Calendar, Google Calendar or Outlook. **Print** puts the semester on one page.

DAJ works this out with fixed rules from the names, dates and points of your assignments, not with an AI, so check it against your syllabus. It needs the first and last day of the semester (**Organize files**) and your due dates. Halo shows one week at a time, so DAJ reads the next six weeks often and the rest of the semester once a day in the background. When dates are missing, the page says up to which day it knows them, and you can paste the rest from a syllabus. Class meetings, work and games from your own Google or Apple calendar don't count, and neither does participation.

**Just the next step:** press **👉 Just the next step** under the message box when an answer feels like too much. DAJ then starts with the one thing to do first, and gives up to five small steps with a rough time for each. A quick question, such as "when is it due?", gets a few short sentences. It stays on until you press it again. Study guides and files you ask for keep their full length.

**What DAJ remembers:** when a chat in a class has been quiet for a minute, the AI on your computer notes what you said about yourself: work you finished, what's hard for you, and how you like things explained. DAJ drops any note whose words you didn't type, and health is never noted. Your next chats in that class use the notes, and **💭** under your question shows it. On the class page, press **Open** beside **DAJ remembers** to fix, add or delete notes, or to turn them off. They stay on your computer and never go to an online AI. Deleting a chat deletes its notes too.

**Work it out with me:** type, paste or attach a problem (a photo works if a model on your computer can see), then press the button under the message box. The AI on your computer solves it first, in private, then DAJ gives you one step at a time. Write your answer and press **Check**. Numbers are compared by DAJ itself, in any unit that fits; words are checked by the AI. **Give me a nudge**, then **A bigger hint**, then **Show me this step** help when you're stuck. A hint that gives the answer away is left out.

**Practice exam:** pick a length, then take it with or without a clock. You can close it and carry on later. DAJ marks choices and numbers itself, and gives half marks for a wrong sign or a slipped prefix. The AI marks written answers one fact at a time, and only counts words that are really in your answer. If you don't agree, change the mark. Calculation answers are worked out by DAJ from the AI's sum, and a problem whose sum doesn't fit its own numbers is left out, so an exam sometimes has fewer questions than usual.

**Linked notes:** short notes about one idea each that link to each other, with a map. Press a link or a dot to move between them. **Save as linked files** puts them in the class's `Study tools` folder as plain `.md` files. To see them in [Obsidian](https://obsidian.md) (free, optional), choose **Open folder as vault** there and pick that folder. DAJ's chats don't read these files, so it never quotes its own notes back to you.

**Find anything:** press **Ctrl+K** (⌘K on a Mac) and type part of a name. It looks through your classes, chats, Studio items, file names and DAJ's own tools.

**Flashcards due:** when you flip a Studio flashcard, answer **Forgot**, **Hard**, **Got it** or **Easy** (or press 1 to 4). Each button says when the card comes back: a card you forgot comes back in 10 minutes, and one you knew waits a few days, then longer each time you know it. Quiz questions you miss become cards too, from the next day. **🃏 Flashcards** on the left shows how many are ready across all your classes, and a class's Studio shows its own. Press it, say or write the answer, press space to check, and answer honestly. A few minutes a day is enough. The timing is [FSRS](https://github.com/open-spaced-repetition/fsrs4anki), the free scheduler Anki also offers, with its standard settings, aiming for 9 in 10 cards remembered. No AI runs during a review, so it's quick on any computer. Your answers stay in DAJ's `data` folder. Deleting a flashcard set or quiz in the Studio takes its cards out too.

**Make files from chat:** ask for one, such as "make me a Word doc about op amps", "turn that into slides" or "write a MATLAB script that plots this", and DAJ writes it and saves it with the class. It makes Word, PowerPoint, Excel, CSV, PDF, MATLAB, SPICE circuit, assembly, Python, Arduino, C, Verilog and VHDL files. Every answer also has **Save as**. In Word files, formulas are real equations you can click and change; in PDFs they're typeset. Check the work before you use it: the AI can be wrong, and your class's AI rules apply.

**Engineering files:** DAJ reads files that most AI tools can't. Attach one, or keep it in a class folder:

| Files | What DAJ reads |
|---|---|
| Multisim (`.ms14` and others back to Multisim 11) | Every part, its value and what each pin connects to. DAJ also simulates the circuit with ngspice, so voltages, currents and waveforms are calculated, not guessed. |
| SolidWorks (`.sldprt`, `.sldasm`, `.slddrw`) | Features in order, dimensions, material, mass, the parts in an assembly, and the preview picture. Not the exact 3D shape. |
| MATLAB (`.m`, `.mlx`, `.slx`, `.mlapp`, `.mat`, `.fig`) | Code, Simulink blocks, variables and their values, and the curves in saved figures. Not `.mat` files saved as v7.3. |
| MPLAB X projects | The chip, the compiler, the last build's result and every source file |
| 3D prints (`.stl`) and LabVIEW (`.vi`) | Size and volume of a print. Only the labels of a LabVIEW program, not its wiring. |

Folders with other names can help any class: add your MATLAB, MPLAB X, Multisim or SolidWorks folder as a reference folder in **Organize files**, then pick it under **Also use another folder** on the class page. DAJ only reads those folders. To keep a class from another semester in your list, open it and tick **Always show this class in my list**.

For engineering questions, the AI on your computer thinks first, which takes longer and gives better answers. **Copy for other AIs** turns an open file into text you can paste into ChatGPT, Gemini or Perplexity.

**Perplexity's Sonar (optional, online):** with an OpenRouter key and **Also show paid models** ticked in Settings, pick a **Perplexity Sonar** model in chat. It searches the web as well as reading the parts of your class files that fit, and lists the web pages it used under its answer. Each question costs about a cent of your OpenRouter credit.

**Use your class folders in other AI tools (optional, do it yourself):** on a class page, open **Use these files in other AI tools** and press **📂 Show the class folder**. [This guide](https://danieltakesgoodcare-ops.github.io/daj/diy.html) shows how to add that folder, or its Google Drive copy, to NotebookLM, Perplexity, ChatGPT Projects, Claude Projects, Claude Code, Codex, Gemini and Copilot.

### Share a class by link

One link opens a whole class in a classmate's DAJ, like a NotebookLM link. Your documents go in as they are; DAJ never rewrites them. [The steps, with pictures](share-a-class.md).

### Share study packs, not class files

Want to help a classmate? Share what you made instead of your class files: on a class page, press **Share** next to **Shared with you**. Tick the chats you want (study guides, flashcards, quizzes, your questions and DAJ's answers, without attached files) and any notes you wrote yourself, confirm it's all your own work, and DAJ saves one `.dajpack` file. Send it on Discord or by email. Your classmate presses **Open a pack** on their class page, and it shows under **Shared with you**, read-only and with your name on it. Their class chats read it too. A pack is plain text: no slides, PDFs, answer keys or other people's work go in it.

**An example beside your work:** in a class chat, say what you're working on, such as "I'm working on the topic 6 essay for STG-242". If your reference folders have an example of it, DAJ shows it beside the chat, half and half. "Help me with my lab 3 report" works too. DAJ picks the example with the same number and never shows topic 5 for topic 6; if there is none, it shows nothing. Say "need help on it" later and it comes back. Examples are only for reading there: no editing, no opening in other apps, no copying or saving from DAJ. Press **Full screen** to see only the example, or **Own window** to keep examples open in their own window beside any other app or AI you like. That window has its own search: pick the class, type what you're working on, and press **Find example**.

**Shared spaces (like a shared NotebookLM notebook, with no account):** a pack is one copy; a shared space keeps itself up to date. Make a folder in Google Drive, OneDrive or Dropbox, share it with your classmates (they need to be able to add files), and make sure it syncs to your computer. On the class page, press **👥 Shared space**, type your name, choose the folder and press **Join**. Classmates do the same with the folder you shared. Each person's DAJ keeps one file there with their own chats and Studio items for that class, as text, and checks for new ones every 10 minutes. Everyone else's show under **Shared with you**, read-only, with their name, and your class chats read them too. Only you can change your chats, and you can't change theirs. Untick **Share my chats** to take yours out while still seeing theirs, or press **Leave**. DAJ never puts class files in the folder and never changes anyone else's file. Anyone who can edit the shared folder could still change files in it from outside DAJ, so share it only with people you trust.

## Due dates from Halo and Canvas

Each class page has a **Due dates** list, so you can see what's coming up. Click **Add** beside it:

- **Halo:** click **Connect Halo**. A Halo window opens inside DAJ. Sign in there the way you always do, on Halo's own sign-in page. When your calendar shows, the window closes by itself. DAJ then reads Halo's **Calendar (All Classes)** page out of sight: every class, this week and the next five, with each item's exact due date and time. It reads Halo again when it opens and every few hours while it's open. Press **Check Halo now** to read it right away. Reading takes a minute or two. If Halo signs you out, DAJ keeps the dates it has and asks you to click **Connect Halo** again. DAJ only reads Halo; it never submits or changes anything there.
- **Or paste from Halo:** open a Halo page with due dates, press **Ctrl+A** then **Ctrl+C**, and paste it into the box. DAJ finds each date and the name next to it.
- **Canvas:** open **Calendar**, click **Calendar Feed** at the bottom right, copy the link, and paste it into the box. DAJ checks the link again every few hours while it's open, so new due dates show up on their own. Press **Check links now** to check right away.
- **Any other calendar:** choose a calendar file (.ics), such as one saved from Google or Outlook Calendar.

**Which class:** DAJ matches each date to a class by its code (such as PSY-102 or psy102) or by a nickname you added in **Also called**. Dates that don't name a class stay with the class you added them for. If you add them in **All classes**, dates that don't name a class show in that semester's **All classes** chat.

**Ask in chat:** in a class chat, ask "what's due this week?" DAJ gives the AI that class's due dates from last week to a few months ahead, sorted by week, along with today's date. The **All classes** chat gets the dates for every class in that semester. This works while **📚 Class files on** is on.

**Privacy:** DAJ never sees or keeps your school password. You type it only into Halo's own sign-in page. Afterward, Halo's sign-in is remembered in DAJ's window data on this computer, the way a web browser remembers it, kept apart from DAJ's own page. To make DAJ forget it, click **Remove** next to Halo under **Added so far**. Your Canvas link works without signing in, so treat it like a password: don't share it. DAJ keeps it and your dates only on this computer, in `data/calendars.json`. To get a new Canvas link, use **Reset** in Canvas's Calendar Feed window, and the old link stops working.

**Files you attach in a class chat** are also copied into that class's folder, named and sorted like organized files, unless the same file is already there. **Copy** on any answer copies it with its headings, lists and tables, ready to paste. In Word, every formula becomes a real equation. Programs that don't know Word's equations, such as most web editors, get the formulas as readable text.

**Review a draft from chat:** attach your draft (and the instructions or rubric, if you have them) and press **✎ Review draft**. DAJ fills in Review a draft with them and the chat, so you can check them and start.

**Ask for a file:** type something like "open my example for lab 2". DAJ looks through file names, then the text inside, and opens the best match. No AI is used, and the file isn't attached until you attach it. If you meant it as a question, press **Ask the AI instead**.

**Older classes:** when you change the semester name, DAJ offers to keep the current classes as older ones. Their files stay where they are, and photos aren't matched to their class times. Each class code can be listed once.

### Due dates in your planners

In the same **Add** window, under **Also put them in your planners**, DAJ can send every assignment to:

- **Google Calendar and Google Tasks:** press **Connect Google** and sign in on Google's own page in your browser. Google is still reviewing DAJ, so that page may say Google hasn't verified the app yet. It lists what DAJ asks for: Drive files it made, its own due-date calendar and task list, plus read-only access to your primary calendar only if you turn on the separate display option. If you're happy with the scopes, choose **Go to DAJ** (it may be under **Advanced**). DAJ makes a **DAJ due dates** calendar and a **DAJ assignments** task list, and only touches those.
- **Show your Google Calendar and Tasks in DAJ (optional):** turn on the separate option in the due-dates planner row. Google then asks for read-only access to your primary calendar. DAJ shows the next six weeks of events and dated open tasks, refreshes every few hours while it is open, and never changes them. This stays off until you turn it on.
- **iCloud Calendar** (shows on your iPhone, iPad and Mac): Apple has no sign-in button for apps, so make an app-specific password: open [your Apple Account](https://account.apple.com/account/manage), choose **Sign-In and Security**, then **App-Specific Passwords**, name it DAJ, and paste it into DAJ with your Apple ID email. DAJ keeps it locked on this computer. You can delete it at Apple any time.

Every assignment gets an alert 1 week before and 1 day before it's due. When Halo moves a date, DAJ moves the event too. DAJ sends new and changed dates every 2 hours while it's open, and right after you add or refresh due dates. If someone deletes the DAJ calendar or task list, DAJ makes it again on the next send.

- **Apple Reminders** (iPhone): Apple doesn't let apps on a computer write into Reminders, so a free Shortcut on the iPhone copies the **DAJ due dates** calendar into a **DAJ** list every morning. [How to add it (5 minutes)](https://danieltakesgoodcare-ops.github.io/daj/reminders.html).
- **Apple Calendar in DAJ:** when iCloud Calendar is connected, DAJ also reads events from your other iCloud calendars and any VTODO reminders Apple exposes, for the next six weeks. It skips DAJ's own due-dates calendar, refreshes every few hours while DAJ is open, and keeps the last good copy if Apple can't be reached. Upgraded Reminders may not be available over CalDAV; other Reminders can be copied into an iCloud calendar with an iPhone Shortcut.
- **Choose where iCloud due dates go:** by default they stay in **DAJ due dates**. In the same planner row, pick another iCloud calendar to move them there. DAJ marks its own events and only updates or removes those; Google continues to use DAJ's separate calendar.

DAJ's [privacy policy](https://danieltakesgoodcare-ops.github.io/daj/privacy.html) says what each connection sends, and where.

## Find files for a chat

Type your question and press **Find files**. DAJ searches the text of your organized files and workspace folder for matching words, and shows the best passages. Tick the ones you want and attach them. Your reference folder is searched only when it's ticked. Inside a class, its examples are ticked for you. Photos aren't searched, and scans are searched once you've attached them in a chat. It reads up to the first 30 pages of each PDF. The first search takes longest.

## Review a draft

1. Paste your draft or choose a file. You can add a word goal, the instructions or rubric, and a sample to compare with.
2. Choose up to nine reviewers. Each is a model plus a focus, such as evidence, clarity, or devil's advocate, so two models can fill all nine places.
3. Read each reviewer's feedback and the final report, save it as a file, or press **Work on it in chat**.

When a review is done, the report is saved in a chat: the chat you sent the draft from, or a new chat in the class you choose under **Save the review in** (the class you were in, at first). The boxes clear as soon as a review starts, so you can begin the next one, and a file you choose there is also copied into that class's folder.

Reviewers give feedback and are told not to rewrite your draft. The matching-wording score is counted by DAJ, not a model: the share of your words that match the sample in runs of six or more, outside quotation marks. It only compares with that one sample. Models make mistakes, and nothing is ever submitted.

## Record a lecture

Ask your professor first. Some classes and schools don't allow recording.

1. Open **Lectures**. If class is on now, DAJ picks it from your schedule. Otherwise choose it, or record without a class.
2. Press **Start recording**. You can pause, and use the rest of DAJ while it records. Keep the laptop lid open.
3. Press **Stop and save**. The audio goes in the class's `Audio` folder with a name like `STG-242L8T5-Lecture-02-12.wav`, and the transcript goes in its `Transcripts` folder. Class chats read the transcripts, never the audio, so answers stay quick.
4. Open the lecture to read it, click a time to hear that part, see related notes, or ask DAJ about it.

- **Your lectures** shows this semester's recordings. Press **Clear this list** for a clean slate; the recordings and transcripts stay in your class folders, and **Show cleared** brings them back. Earlier semesters are one click away.
- Audio is written to disk about once a second. If DAJ or the computer stops, the recording is waiting under Lectures the next time you open DAJ.
- Related notes come from the same class's organized folder. They're matched by shared topic words, date, and lecture number, and DAJ says why each one matched. Your reference folder isn't read.

**Limits:** English only, up to 8 hours, about 115 MB an hour. Transcripts can get names, numbers, and equations wrong, and don't say who is speaking. Photos are matched by date and lecture number, not by what's in them. When you ask DAJ about a lecture, it reads the first 60,000 characters, roughly the first hour.

## Your phone and tablet

DAJ's own page for iPhone, iPad and Android, with three buttons: **Scan**, **Record** and **Ask**. The class that's on now is picked already. It lists this semester's classes, and older ones you ticked **Always show** in DAJ.

- **Scan:** take a picture of each page, or choose photos or a PDF. Several pages become one PDF with white paper. DAJ files it in the class and week by the day you took it, and reads what's written on it, so class chats find it.
- **Record:** the phone's microphone is closer to your professor than the laptop's. Lay the phone near the front with DAJ open; the screen goes dark after 10 seconds. A call doesn't end the recording. DAJ writes it down like any lecture. A recording from Voice Memos works too. Ask your professor first.
- **Ask:** type, or tap the microphone on your keyboard, and add a photo if you like. The AI on your laptop, or on your server, answers with your class files. Scan a page, then ask about it: DAJ brings along what you scanned for that class in the last 15 minutes. Another question within 3 hours goes on in the same chat, and you find the chats in DAJ too.

Nothing gets lost: without a connection, everything stays on the phone and goes out when you open the page again.

**What you need:** the free [Tailscale](https://tailscale.com/download) app on the phone and on the laptop (or server), signed in to the same account. It connects only your own devices. No app store and no account with DAJ.

**Set it up:** open **Settings and privacy**, then **Phone**, and pick one:

- **DAJ itself runs on your home server:** press **Add a phone**. That's all: the phone page is at DAJ's own address, with `/phone/` at the end. Questions are answered and scans are read day and night, with no computer on.
- **With only this laptop:** run the line DAJ shows once, paste the address it prints, and press **Turn it on**. The phone sends things while DAJ is open, and keeps them until then.
- **DAJ on your laptop, and a home server** (TrueNAS, or any server with Docker Compose 2.23.1 or newer): you can scan and record with the laptop closed. DAJ collects everything the next time it's open, and questions wait for it too.
  1. On Tailscale's [DNS page](https://login.tailscale.com/admin/dns), turn on **MagicDNS** and **HTTPS Certificates**.
  2. In DAJ, press **Copy the app**. On TrueNAS, open **Apps**, **Discover Apps**, the three dots, **Install via YAML**, name it `daj-phone`, paste and save. On another server, save it as `compose.yaml` in a folder of its own and run `docker compose up -d` there.
  3. Open the log of its part called `door` (`docker compose logs door`) and click the link in it once, so Tailscale lets the server in.
  4. In Tailscale's [list of machines](https://login.tailscale.com/admin/machines), open the menu of `daj-phone` and choose **Disable key expiry**, or it stops after about 6 months. Its full name is there too, like `daj-phone.your-tailnet.ts.net`.
  5. Type that name in DAJ, with `https://` in front, and press **Connect**.

  This opens no port at home, and only your own devices get in. Every secure web address is on a public list, so this name is too. The list doesn't let anyone in.

Then press **Add a phone**, open the address on the phone, and type the code. It works for 15 minutes, on up to 5 of your devices. **On an iPhone:** open it in Safari, tap **Share**, then **Add to Home Screen**, and type the code in the app on the Home Screen, not in Safari. **On Android:** open it in Chrome and choose **Install app** in the menu. Lost the phone? Press **Forget** next to its name.

**Limits:** an iPhone stops recording in a web page when you lock the screen or open another app, so keep DAJ in front (or record in Voice Memos and send it after). A recording is about 115 MB an hour, so use Wi-Fi if your data plan is small. 300 MB for a PDF. Photos and recordings leave the phone as soon as the server has them, and what DAJ has sorted leaves the list by itself. **Wipe** clears the rest from the phone. The server keeps a copy for 30 days after DAJ has filed it.

## Talk to DAJ

*New in 0.2.0.*

- Click **🎤 Talk**, ask your question, then click **Done talking**. Your words appear in the message box so you can fix them before you send. Press Esc to cancel. Questions can be up to two minutes long, in English.
- Click **Read aloud** on any answer to hear it, or turn on **Read answers** to hear each new one. It's off at first, and DAJ never starts reading by itself while a lecture is recording.
- Listening and speaking both happen on your computer. The sound is deleted as soon as it's been used.
- The voice works out how to say names and terms it doesn't know, so some will sound a little off. It can also stumble on long formulas.

## More AI models (free, on your computer)

DAJ comes with Qwen 3.5. In **Settings and privacy**, **More AI models**, you can download others for different styles of answers: DeepSeek R1 8B, NVIDIA Nemotron 3 Nano 4B, Microsoft Phi-4 mini, Mistral 7B, and Meta Llama 3.2 3B. Each is between 2 and 5.2 GB and is checked before DAJ uses it. Pick one for each question in the list at the top of the chat, or for **Ask AI** in **Organize files**. Bigger models answer better but more slowly.

Not sure which to use? Pick **Auto (best for this question)** at the top of the list. DAJ then picks one of the models on your computer for each question, by simple rules, without asking an AI:

- A picture attached: the model that can look at pictures.
- Math, proofs, physics, engineering, code, or "step by step": DeepSeek R1, if you've downloaded it. It thinks first, so it's slower.
- Your files or class files: Qwen 3.5.
- A short, simple question: the smallest, quickest model.
- Anything else: Qwen 3.5.

A small line under each answer says which model Auto picked and why. Auto never picks an online model.

## Online models (optional)

*New in 0.2.0.*

DAJ uses the AI on your computer unless you change it. If you want a bigger model, you can add your own key in **Settings and privacy**, **Online models**:

| Service | What you get | Good to know |
|---|---|---|
| [Groq](https://console.groq.com/keys) | Open models, such as OpenAI's gpt-oss, on a free plan with [daily limits](https://console.groq.com/docs/rate-limits) | [Groq says](https://console.groq.com/docs/your-data) it doesn't keep messages by default, except to fix problems or look into misuse |
| [OpenRouter](https://openrouter.ai/settings/keys) | Some free models, with a small [daily allowance](https://openrouter.ai/docs/api/reference/limits). With paid credit, also GPT, Claude, and Gemini. | Free models may keep or learn from what you send. Check your OpenRouter privacy settings. |
| [OpenAI](https://platform.openai.com/api-keys) | GPT models, the ones behind ChatGPT | Pay as you go; a ChatGPT Plus subscription doesn't include it |
| [Anthropic](https://console.anthropic.com/settings/keys) | Claude models | Pay as you go; a Claude Pro subscription doesn't include it |
| [Google Gemini](https://aistudio.google.com/apikey) | Gemini models, with a free plan | On the free plan Google may use what you send to improve its products |
| [Perplexity](https://www.perplexity.ai/account/api/keys) | Sonar models, which search the web and list their sources | Pay as you go, separate from Perplexity Pro. Connecting sends one tiny test message. |
| [Mistral](https://console.mistral.ai/api-keys) | Mistral's models, with a free plan | |
| [DeepSeek](https://platform.deepseek.com/api_keys) | DeepSeek's models, good at math and step-by-step reasoning | Pay as you go; its servers are in China |
| [xAI](https://console.x.ai) | Grok models | Pay as you go |

- **What you send leaves your computer.** The whole chat goes to the service you picked, with its attached files. DAJ asks first when something hasn't been online yet. Don't send anything private.
- Online models are only for chat. Sorting, photos, draft reviews, the council, and chat names always use the AI on your computer. DAJ also goes back to it every time you open the app.
- You set how many messages a day DAJ may send. The service has its own limits too, and they can change.
- Paid models stay hidden until you turn them on. They spend your OpenRouter credit, so set a spending limit on the key.
- Your key is locked to your Windows account and only sent to the service it's for. Never share it or post it.
- Check each service's age rules and your school's AI rules first.

Online models were tested with a pretend service, not yet with real keys.

## DAJ on a home server

*New, a preview.* DAJ can run on a home server instead of your computer: it's open day and night, your laptop does none of the AI's work, and every device uses the same DAJ from its browser. Windows, Mac, Linux, Chromebooks, phones and tablets all work, with nothing to install on them but [Tailscale](https://tailscale.com) (free for personal use).

You need a server with an Intel or AMD processor, about 8 GB of free memory and 15 GB of free space. With an NVIDIA graphics card of 6 GB or more, answers come much faster.

1. Copy the text of [compose.yaml](https://github.com/danieltakesgoodcare-ops/daj/blob/main/server/compose.yaml). Change `America/New_York` in it to your own time zone, because DAJ sorts files by the day.
   - **TrueNAS:** open **Apps**, **Discover Apps**, the three dots, **Install via YAML**. Name it `daj`, paste the text and press **Save**.
   - **Any computer with Docker** (Linux, Windows or Mac, with Docker Compose 2.23.1 or newer): save it as `compose.yaml` and run `docker compose up -d` in that folder.
2. Open the log of the part called `door` (with Docker: `docker compose logs door`). Open the Tailscale link in it and let the server in. In Tailscale, **MagicDNS** and **HTTPS certificates** have to be on. In its [list of machines](https://login.tailscale.com/admin/machines), open the menu of `daj` and choose **Disable key expiry**, or it stops after about 6 months.
3. On any device with Tailscale, open `https://daj.<your tailnet>.ts.net` and choose a password. Do this right away, because the first visitor chooses it. To have it as an app, use your browser's **Install** or **Add to Home Screen**.

- **Phone and tablet:** in **Settings and privacy**, open **Phone** and press **Add a phone**. [What it does](#your-phone-and-tablet)
- **How fast it is:** measured with four cores of a laptop and no graphics card, an answer from class files takes about a minute, a scanned page about a minute, and a 50-minute lecture about 15 minutes. An older server takes longer. You don't have to wait: put the phone away, and it's there when you look again.
- **Files:** the server's folder has `New files` and `Classes`. To use folders you have already, change the part before `:/files` in the text, for example to `/mnt/tank/school`. DAJ copies files; it never moves or deletes them.
- **First start:** the AI is 3.4 GB, and the lecture and voice programs about 600 MB. DAJ opens meanwhile.
- **Updates:** it looks for a new DAJ every night at 4 and each time it starts.
- **Safety:** no port is opened at home and nothing is on the internet. Only your own Tailscale devices reach it, and they need the password. To sign a device out, open `/logout` at the end of the address. Forgot the password? Delete `door.json` in DAJ's data folder and restart it.
- **Not on a server:** reading Halo by itself, Google and iCloud sign-in, keys for online models, saving as PDF, and opening files in their own program. Those need the DAJ app on a computer. DAJ on the server and DAJ on your computer are two separate ones: chats and settings aren't shared between them.

## Not built yet

- Uploading the shared library for you, and letting Discord members add files themselves. For now, they send files to whoever runs the library.
- Connecting to email directly. For now, save attachments to the folder DAJ watches, or drop them on DAJ.
- Encrypted sharing links for files and chats, and emailing yourself a file.
