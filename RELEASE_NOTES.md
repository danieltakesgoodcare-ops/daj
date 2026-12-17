Version 0.3.2 brings Flashcards due: Studio flashcards and quiz questions you missed come back just before you'd forget them. Version 0.3.1 reads scanned and handwritten PDFs, and lets you choose your own reviewer focus, class and folder. Version 0.3.0 brought Multisim, SolidWorks, MATLAB and MPLAB X files and simulated circuits, a Studio with mind maps, slides, infographics, tables, reports and videos, and Word, PowerPoint, Excel, PDF and code files made from chat. Version 0.2.12 brought DAJ for Linux and Chromebooks (preview), matches classmates' folders by name, uses class folders you made yourself, and can show your Google and Apple calendars next to your due dates. Version 0.2.11 turned on Connect Google, for due dates in Google Calendar and Google Tasks and a copy of your class folders in Google Drive. Version 0.2.10 fixed updates that downloaded but never went in, and wrong-key messages for Gemini and xAI. Version 0.2.9 brought due dates in Apple Reminders on your iPhone, and DAJ rebuilds its calendar or task list if one is deleted. Version 0.2.8 brought study packs you can share with classmates instead of class files, an Engineering Files folder for MATLAB, SolidWorks, Multisim, LabVIEW and more, keys for OpenAI, Anthropic, Gemini and other AI companies, and a guide for using your class folders in other AI tools. Version 0.2.7 brought study tools for every class, Perplexity's Sonar in chat, and due dates sent to iCloud Calendar with alerts 1 week and 1 day before. Version 0.2.6 brought DAJ for Mac (preview, Apple silicon). Version 0.2.5 brought a Semester menu with all your past classes, a General inquiries chat that reads every file, a copy of your class folders in Google Drive for Perplexity and NotebookLM, and DAJ now updates itself. Version 0.2.4 brought Auto, which picks the best AI model for each question. Version 0.2.3 brought due dates read from Halo by DAJ itself and a new tour video. Version 0.2.2 brought class chats that read your files, due dates from Halo and Canvas, a chat for the whole semester, and more AI models.

**[▶ Watch the tour](https://danieltakesgoodcare-ops.github.io/daj/)** · **[Join the Discord](https://discord.gg/xYjCWYP59t)**

**New in 0.3.2**
- **Flashcards due:** Studio flashcards now remember how you did. Flip a card, then answer **Forgot**, **Hard**, **Got it** or **Easy** (keys 1 to 4). Each button says when the card comes back: 10 minutes if you forgot it, a few days if you knew it, and longer each time after that.
- **Quiz questions you miss become cards**, from the next day, with the right answer and why.
- **🃏 Flashcards due** on the left shows how many cards are ready across all your classes. Each class's Studio shows its own, with **Study them**.
- This is spaced repetition, the study method that apps like Anki are built on: a few minutes a day, right before you'd forget, beats rereading. DAJ times it with FSRS, the free scheduler Anki also offers, aiming for 9 in 10 cards remembered.
- It all runs on your computer with no AI needed during a review, so it's quick even without a graphics card.
- If you have 0.2.10 or newer, this update installs itself when you close DAJ.

**New in 0.3.1**
- **Scans and handwriting:** attach a PDF that's a scan, a phone photo or handwritten notes, and DAJ reads it instead of saying "No text found". Qwen 3.5 4B, the model that comes with DAJ, looks at each page on your computer and writes out what's on it, math included. Nothing goes online.
- It reads up to 20 pages, about 10 to 30 seconds a page with a graphics card. Each scan is read once: DAJ keeps the text, so class chats and **Find files** search it from then on.
- Handwriting can be misread, so press the attached file to check its text. If a page can't be read, DAJ says which one.
- Also works from **Find files**, from a file you open in your folder, and in **Review a draft**, which can read a photo of your writing too.
- **Choose your own:** in **Review a draft**, type what a reviewer should look for. In **Organize files**, type a class, project or folder that isn't in the list, and DAJ adds it.
- **Always show a class:** open a class from another semester and tick **Always show this class in my list**.

**New in 0.3.0**
- **Engineering files:** DAJ reads Multisim circuits, SolidWorks parts, assemblies and drawings, MATLAB and Simulink files, MPLAB X projects, 3D prints, and the labels in LabVIEW programs. Attach one, or keep it in a class folder. **Copy for other AIs** turns an open file into text for ChatGPT, Gemini or Perplexity.
- **Real circuit numbers:** DAJ simulates Multisim circuits with ngspice on your computer, so voltages, currents, gain and waveform graphs are calculated, not guessed. Press **Run this circuit** on a circuit the AI writes. Digital chips are worked out as logic, not simulated.
- **Thinks first:** on engineering questions, the AI on your computer works the problem out before it answers. It takes longer.
- **Studio:** each class page now has a video overview, flashcards that flip, a quiz that keeps score, a mind map, a slide deck, an infographic, a data table and reports, next to the study guide and audio overview. Save them as files, or put them in a study pack.
- **Files from chat:** ask for a Word document, PowerPoint, Excel workbook, PDF, MATLAB script, SPICE circuit or other code, and DAJ saves it with the class. Every answer also has **Save as**.
- **Use any folder for any class:** on a class page, under **Examples**, pick **Also use another folder**, such as your MATLAB or MPLAB X folder, and that class's chat reads it too.
- **Your own folders inside a class:** DAJ sorts into the folders you already have in a class folder, and a week number in a filename beats the date.
- DAJ can't draw a SolidWorks part or a finished Multisim schematic. The AI can be wrong, so check its work.

**New in 0.2.12**
- **DAJ for Linux and Chromebooks (preview):** for 64-bit computers with an Intel or AMD processor and at least 8 GB of memory. On a Chromebook, follow the [Chromebook guide](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/chromebook.md). On Debian or Ubuntu, get the file that ends in `linux.deb`; on other Linux, the one that ends in `linux.AppImage`. After that, DAJ updates itself there too. It was built and opened on a Linux test computer, but hasn't been tried on a real student's Chromebook yet, so tell us on Discord how it goes.
- **Classmates' folders match by name:** if you add a folder such as "Linear Algebra notes" as a reference folder, DAJ now uses the folder's own name to find its class. Before, it only looked at the names inside it.
- **Your own class folders count:** if you already have a folder named for a class, such as `EEE-302`, right inside the folder where DAJ puts organized files, DAJ now reads it and sorts that class's new files into it. Files DAJ already sorted stay where they are and still show.
- **See your Google Calendar and Tasks in DAJ (optional, off until you turn it on):** in **Due dates**, press **Add**, then turn on **Show my Google Calendar and Tasks in DAJ**. Google asks for read-only access to your main calendar, and its page may still say it hasn't verified DAJ yet. DAJ shows the next six weeks and never changes your events.
- **See your Apple Calendar in DAJ:** when you connect iCloud Calendar, DAJ also shows events from your other iCloud calendars for the next six weeks. If you connected iCloud before this version, turn it off and connect it again to start this.
- **Pick where iCloud due dates go:** keep them in **DAJ due dates**, or choose another of your iCloud calendars. DAJ only changes or removes events it made.
- If you have 0.2.10 or 0.2.11 on Windows, this update installs itself when you close DAJ.

**New in 0.2.11**
- **Connect Google:** in a class's **Due dates**, press **Add**, then **Connect Google** under **Also put them in your planners**. Every assignment goes in a **DAJ due dates** calendar, with alerts 1 week and 1 day before, and a **DAJ assignments** list in Google Tasks. DAJ only touches the calendar and list it made.
- **Google Drive without the Drive app:** in **Organize files**, step 1, press **Connect Google Drive**, and DAJ uploads your organized class folders to **DAJ School Folders** in your Drive. It can only see the files it put there.
- You sign in once, on Google's own page in your browser. Google is still reviewing DAJ, so that page may say Google hasn't verified the app yet. It lists what DAJ asks for: only calendars and files DAJ made, plus your Google Tasks lists. If you're happy with that, choose **Go to DAJ** (it may be under **Advanced**). What DAJ sends to Google is on the [privacy page](https://danieltakesgoodcare-ops.github.io/daj/privacy.html).
- If you have 0.2.10 on Windows, this update installs itself.

**New in 0.2.10**
- **Updates go in again:** since 0.2.5, DAJ downloaded each new version but the small helper that swaps it in was closed by Windows before it could run, so DAJ stayed on the old version. That's fixed. **If you're on 0.2.5 to 0.2.9 on Windows, download this version once by hand** (Download below); from then on DAJ updates itself when you close it.
- **Clearer key messages:** Google Gemini and xAI (Grok) answer a mistyped key differently from the other companies, so DAJ said "try another model". It now says the key wasn't accepted.

**New in 0.2.9**
- **Apple Reminders:** Apple doesn't let apps on a computer write into Reminders, so a free Shortcut on your iPhone now copies the **DAJ due dates** calendar into a **DAJ** list every morning. [How to add it (5 minutes)](https://danieltakesgoodcare-ops.github.io/daj/reminders.html). The due dates window links to it.
- **Sturdier planners:** if you delete the **DAJ due dates** calendar (Google or iCloud) or the **DAJ assignments** task list, DAJ notices on its next send and makes it again with all your due dates.
- **Privacy policy:** a plain-words [privacy page](https://danieltakesgoodcare-ops.github.io/daj/privacy.html) says what each optional connection sends and where. Google sign-in (Drive, Calendar and Tasks) is finished and tested, and turns on in an update once Google approves DAJ.

**New in 0.2.8**
- **Share study packs, not class files:** on a class page, press **Share** next to **Shared with you**, tick the chats (study guides, flashcards, quizzes) and your own notes, and DAJ saves one `.dajpack` file to send to classmates. They press **Open a pack**, and it shows read-only under **Shared with you**, with your name, and their class chats read it. No slides, PDFs or other people's work go in a pack.
- **Engineering Files:** MATLAB, Simulink, Multisim, SolidWorks, LabVIEW, AutoCAD, LTspice, KiCad, Arduino, Mathcad and ANSYS files go in each class's **Engineering Files** folder with their names unchanged, so they still open together. DAJ now reads Simulink models, MATLAB apps, Mathcad Prime worksheets, LabVIEW projects, KiCad files and netlists, and **Open in app** opens engineering files in their own program.
- **More AI companies:** in Settings and privacy, Online models now take keys from OpenAI (ChatGPT's models), Anthropic (Claude), Google Gemini, Perplexity, Mistral, DeepSeek and xAI (Grok), as well as Groq and OpenRouter.
- **Use your class folders in other AI tools (DIY):** each class page has **Use these files in other AI tools**, with **📂 Show the class folder** and a [step-by-step guide](https://danieltakesgoodcare-ops.github.io/daj/diy.html) for NotebookLM, Perplexity, ChatGPT Projects, Claude Projects, Claude Code, Codex, Gemini and Copilot.
- If you have 0.2.5 or newer on Windows, this update installs itself.

**New in 0.2.7**
- **Study tools:** each class page has **Study guide**, **Flashcards**, **Practice quiz** and **Audio overview**, made from that class's files in a new chat. Type a topic or leave it empty to cover the whole class. The audio overview is read out by DAJ's voice and saved in the class's `Study tools` folder.
- **Perplexity's Sonar (optional, online):** with an OpenRouter key and paid models ticked, pick Perplexity Sonar in chat. It searches the web and reads your class files, and lists the web pages it used under the answer.
- **Due dates in your planners:** in a class's **Due dates**, **Add**, turn on **iCloud Calendar** with an app-specific password from your Apple Account. Every assignment shows on your iPhone, iPad and Mac with an alert 1 week before and 1 day before, and moves when Halo moves it.
- **Coming next:** Google Calendar, Google Tasks and a Google Drive copy without the Drive app, through **Connect Google**. The buttons appear in an update once DAJ's Google sign-in is approved.
- If you have 0.2.5 or 0.2.6 on Windows, this update installs itself.

**New in 0.2.6**
- **DAJ for Mac (preview):** download `DAJ-0.2.6-mac.zip`, for Macs with M1 or newer. Open `Mac - read me first.txt` inside it: drag DAJ to Applications, double-click **Get the AI model.command**, then right-click DAJ and choose Open the first time. The Mac app was built and opened on GitHub's Macs, but hasn't been tried on a real student's Mac yet, so tell us on Discord how it goes.
- If you have 0.2.5 on Windows, this update installs itself.

**New in 0.2.5**
- **Semester menu:** pick a semester above your classes to see its classes and its All classes chat, back to your first year.
- **🌐 General inquiries:** a chat at the top of the list that reads every file DAJ knows: every class, every semester, your projects, your reference folders and your due dates.
- **Google Drive copy, for Perplexity and NotebookLM:** in Organize files, step 1, choose **Also keep a copy in** and pick a Google Drive folder. DAJ copies every organized file there with the same folders, so each class's Perplexity project and NotebookLM notebook can use them. Recordings are left out; their transcripts are copied. Nothing is ever deleted or overwritten there.
- **DAJ updates itself:** from this version on, DAJ checks GitHub every few hours, downloads only its own code, checks it, and puts it in when you close it. Turn it off in Settings and privacy. This version still needs the normal download once.

**New in 0.2.4**
- **Auto (best for this question):** pick it at the top of the model list in chat, and DAJ chooses one of the models on your computer for each question. Pictures go to the model that can see, math, physics, engineering, code and "step by step" go to DeepSeek R1 if you downloaded it, your files go to Qwen 3.5, and short questions go to the quickest model. A small line under each answer says which model it picked and why. Auto never picks an online model.
- Due dates from Halo show the assignment's name even when Halo's details only list the points.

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

**On a Mac:** open `Mac - read me first.txt` in the zip that ends in `mac.zip`. **On Linux or a Chromebook:** see [Get DAJ](https://github.com/danieltakesgoodcare-ops/daj#get-daj-linux-and-chromebook-preview).

**To update by hand on Windows:** close DAJ, extract the new zip, and copy everything inside the new `DAJ` folder into your old one, replacing files. Your chats, settings, and AI models stay.

**Good to know**
- This is an early version. AI makes mistakes, so check its answers.
- Online models still haven't been tested with real keys. Please [report problems](https://github.com/danieltakesgoodcare-ops/daj/issues).

**Possible future features (if people ask for them)**
- Working inside Word, such as a DAJ panel in Word's ribbon.
- Sending notes to an Obsidian vault.
- Importing photos from a phone over a cable.

Tell us in the [Discord](https://discord.gg/xYjCWYP59t) or [open an issue](https://github.com/danieltakesgoodcare-ops/daj/issues) if you want one.
