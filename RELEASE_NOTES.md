DAJ now reads your due dates from Halo by itself, plus small fixes and a new tour video. Version 0.2.2 brought class chats that read your files, due dates from Halo and Canvas, a chat for the whole semester, and more AI models.

**[▶ Watch the tour](https://danieltakesgoodcare-ops.github.io/daj/)** · **[Join the Discord](https://discord.gg/xYjCWYP59t)**

**Fixed in 0.2.3**
- `DAJ_Copy_Log.csv`, the record of every copy, is now kept in DAJ's `data` folder instead of your class folders.
- Before your semester starts, the Lectures list shows all your recordings.
- Asking for an example, such as "open my example for lab 2", finds examples you copied into a class's Examples folder.
- **Due dates from Halo, by themselves:** on a class page, click Due dates, then Add, then Connect Halo, and sign in once on Halo's own sign-in page. After that, DAJ reads every class's due dates from Halo every few hours and shows them on each class page, so you can ask "what's due this week?" in a class chat or the All classes chat. DAJ never sees your password and only reads Halo.
- New tour video for this version.

**New in 0.2.2**
- **Chats read your class files:** ask a question in a class chat and DAJ searches that class's files on your computer, sends the parts that fit, and lists what it read under your question. Before, the AI only saw file names.
- **All classes:** a chat for the whole semester, such as "Fall 2026", for questions that cover every class.
- **Review draft from chat:** one button sends your draft and the chat into **Review a draft**. Finished reviews are saved in the class's chats, and the reviewer clears for the next draft.
- **Copy** on every answer, keeping headings and lists when you paste into Word or Google Docs.
- **Due dates from Halo and Canvas:** paste a Halo page or a Canvas calendar link, and each class page and chat knows what's due.
- **Files you attach in a class are saved in that class's folder.**
- **Sort new files by themselves** when DAJ is sure of the class, for example photos Phone Link sends during class. Apps and installers in Downloads are always left alone.
- **More files you can attach:** PowerPoint (with speaker notes), Excel, MATLAB live scripts, more code files, and pictures, including iPhone photos.
- **Examples in each class:** copy each class's files from your reference folders into an `Examples` folder inside that class. You can also add more than one reference folder.
- **Lectures:** audio goes in an `Audio` folder and transcripts in a `Transcripts` folder. Chats read only the transcripts. The list shows this semester, and **Clear this list** gives you a clean slate without deleting anything.
- **More AI models:** download DeepSeek, NVIDIA Nemotron, Microsoft Phi, Mistral, or Meta Llama in Settings, and pick one for each question, including in **Organize files**.
- Class folders sort by type of file (Notes, Slides, Assignments…) unless you choose weeks.

**Removed:** sending to an Obsidian vault.

**To install (64-bit Windows 10 or 11, about 6 GB free)**
1. Download the `DAJ` zip that ends in `windows.zip` below, right-click it, and choose **Extract All**.
2. In the `DAJ` folder, double-click **Get the AI model**. It downloads about 3.3 GB, once.
3. Double-click **DAJ**.

Windows may say it doesn't recognize the app, because DAJ isn't signed with a paid certificate. If the AI doesn't start, see [Get DAJ](https://github.com/danieltakesgoodcare-ops/daj#get-daj-windows).

**To update:** close DAJ, extract the new zip, and copy everything inside the new `DAJ` folder into your old one, replacing files. Your chats, settings, and AI models stay.

**Good to know**
- This is an early version. AI makes mistakes, so check its answers.
- Online models still haven't been tested with real keys. Please [report problems](https://github.com/danieltakesgoodcare-ops/daj/issues).

**Possible future features (if people ask for them)**
- Working inside Word, such as a DAJ panel in Word's ribbon.
- Sending notes to an Obsidian vault.
- Importing photos from a phone over a cable.

Tell us in the [Discord](https://discord.gg/xYjCWYP59t) or [open an issue](https://github.com/danieltakesgoodcare-ops/daj/issues) if you want one.
