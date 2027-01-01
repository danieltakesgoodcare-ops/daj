# What came in earlier versions of DAJ

The newest version is on the [Releases page](https://github.com/danieltakesgoodcare-ops/daj/releases/latest).

**New in 0.10.0: the Animated explainer**
- On a class page, press **🎞 Animated explainer** in the Studio. Type a topic, or leave it empty. DAJ makes a short lesson in moving pictures from your own files, and reads it to you.
- **17 kinds of pictures:** formulas that change step by step, graphs with their slope or area, circuits with the current moving, waves, arrows, matrices, sorting and searching, binary, chemical equations, timelines, bars and more.
- **DAJ does the math, not the AI.** The AI only writes the script. DAJ works out every answer itself, checks each step of a solution with numbers, and leaves out what doesn't add up. If the AI slips on a value from your files, such as 1 nF instead of 10 nF, DAJ puts the right one back. A line under the lesson says how much it checked.
- **How long it takes:** 10 to 45 seconds on our laptop, and about a minute without its graphics card.
- **Make it yours:** wide for a computer or tall for a phone, in Night, Paper or Chalkboard, with or without voice and captions.
- **Keep it:** save it as a video, Word or PDF. If a scene loses you, press **Ask about this**.
- What it can't do: draw anything outside its 17 pictures. And the words come from an AI, so check anything important against your files.

**New in 0.10.0: real equations in Word**
- Press **Copy** on an answer and paste it into Word: every formula arrives as a real Word equation you can click and change, with its number at the right edge if it has one. Tables come with lines, and headings are Word headings.
- **Save as Word** does the same, and a PDF shows the formulas typeset. Before, both had them as plain text, like "1/(2πRC)". Programs that don't know Word's equations, such as most web editors, get readable text.
- **Fixed:** in a chat, a formula under a numbered step showed up as "0" or "1" instead of the formula. And in flashcards, quizzes and exams, 0.1 µF could read as "0.1 muF", and one over 2R as "1/2R" instead of "1/(2R)".

**Also new in 0.10.0**
- **Videos save faster:** DAJ no longer has to play a video to save it (an older browser still does). A 75-second lesson took 44 seconds on our laptop.
- **Units read aloud the right way:** 10 kΩ is "ten kilohms", 0.1 µF is "zero point one microfarads".
- **On a phone,** the buttons at the top fit the screen again.
- **Lectures:** a lecture's own transcript isn't listed as one of its related files anymore.
- **Home server and class library:** one slow visitor can't hold up everyone else's sign-in, and big downloads need less memory.

**New in 0.9.0: the phone scanner**
- **It finds the page.** Take a picture of your notes, and DAJ cuts out the page, straightens it and makes the paper white. If an edge is off, press the crop button and drag the corners.
- **As many pages as you like** in one PDF. DAJ's AI on your own computer reads up to 60 pages of a scan, handwriting too.
- **Search inside your scans:** once DAJ has read a scan, the text is in the PDF itself, so any PDF program can search it and copy from it.
- **It goes to two places by itself:** its class folder in DAJ, and your Downloads folder with a clear name, like "DAJ Scan Dec 29, 2026.pdf". You can turn the copy off in Settings, Phone.
- **Save or share the PDF** straight from the phone, too. No account, no page limit, and nothing goes to a company.
- If your phone is already paired through a home server, copy the server text again in Settings, Phone, and paste it with Edit to get the new scanner.

**New in 0.9.0: Paper plan**
- On a class page, press **Paper plan** in the Studio and say what you're writing, such as "lab report on RC filters".
- **See how finished papers for that class are laid out:** their sections in order, how long they are, how many figures, tables and sources they have, and how they cite. They come from your own files, your reference folders, and the DAJ community if you turned it on.
- **Find real sources:** the books and articles those papers used, with a link to open each one and read it yourself.
- **Start your own outline in Word:** tick the sections your teacher asks for, and each one starts with a question to answer. No sentence from anyone else's paper goes in it.
- No AI is used for this. DAJ reads the layout straight from the files, so it works on any computer, right away.
- **Shared files stay in DAJ:** a file another student shared never opens in Strike Notes or another app, however it's asked for.

**New in 0.7.0**
- **Share a class with one link:** press **Share by link** on a class page. Whoever has the link opens the class in DAJ, reads the files and asks questions about them, like a shared NotebookLM notebook. [The steps, with pictures](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/share-a-class.md).
- **Your documents stay as they are.** DAJ never rewrites them. With **Keep names private** on, a document with a name, email or phone number in it is left out, and DAJ tells you which ones. It can miss a name, so look through the files first.
- **For looking, not for copying:** shared files have no save, print or open button. On Windows, screenshots of an open shared file come out black. That stops a quick copy, not a photo of the screen or somebody who knows computers well.
- **You keep control:** the files sit locked in your own Google Drive or Dropbox. Delete that file, and the link stops working. Classes people already opened stay on their computers.
- If you have 0.2.10 or newer, this update installs itself when you close DAJ.

**New in 0.6.0**
- **Take names out of a study pack:** tick it in **Share a study pack**. The pack then comes from "an anonymous student", and names, emails, phone numbers and student numbers are removed from its text. It works on typed text and can miss some, so open the pack once before you send it.
- **DAJ and Strike Notes work together:** open any document from DAJ in [Strike Notes](https://danieltakesgoodcare-ops.github.io/strike-notes/about.html), the free notes app, and write on it with a pen. PDFs and pictures open as they are, other documents as typed pages. Under an answer, press **Save as**, then **Export to Strike Notes**. Your browser hands the file over directly, and Strike Notes asks before it opens it.
- **Notes from Strike Notes** that land in your class folders get sorted into the right class.

**New in 0.5.0**
- **Your phone and tablet** (iPhone, iPad, Android): scan pages, record lectures with the phone's microphone, and ask DAJ, from one page on your Home Screen. DAJ files pages in the right class and week and writes lectures down. With a home server it works while your laptop is closed; without one, while DAJ is open. It needs the free Tailscale app, and everything stays between your own devices. [How to set it up](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/guide.md#your-phone-and-tablet)
- **DAJ on a home server** (preview): run DAJ on a NAS or an old computer with Docker, and use it from the browser of any device, so your laptop does none of the work. It has its own password and stays between your own Tailscale devices. [How to set it up](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/guide.md#daj-on-a-home-server)
- **Just the next step:** press it under the message box when an answer feels like too much. DAJ starts with the one thing to do first, and gives up to five small steps with a rough time for each. It stays on until you press it again.
- **Diagrams** (in a class's Studio): your files as a picture of what leads to what, step by step, with yes-or-no branches. Click a step to read about it.
- **DAJ remembers:** when a class chat has been quiet for a minute, the AI on your computer notes what you finished, what's hard for you, and how you like things explained. Your next chats in that class use it. Press **Open** beside **DAJ remembers** on the class page to read, fix or delete notes, or to turn them off. They stay on your computer.
- **Easier to start:** press **Download** on the first page and DAJ gets its AI by itself, even if your internet drops in between. It also suggests your Downloads folder and fills in the semester.
- **A calmer look:** drawn icons, windows that open from where you clicked, and Studio buttons that fill up while they work.
- **Faster with Ollama and LM Studio:** answers start right away. Some models used to think in silence for a minute or two first.
- **Safer updates on Windows:** if another program holds one of DAJ's files during an update, you keep the version you had. That protects every update after this one.
- The AI can still note or draw something wrong, so check it against your files.
- If you have 0.2.10 or newer, this update installs itself when you close DAJ.

**New in 0.4.1**
- **DAJ opens on Today** once you have classes, even when the intro plays every time. Before, the intro always ended on Organize files.
- **A long class list is easier to use:** the whole left side scrolls together, instead of your classes sharing a small box.
- **Safer saving:** closing DAJ in the middle of a save can't leave a half-written chat, Google sign-in or upload record any more.

**New in 0.4.0**
- **🏠 Today:** DAJ opens on what's worth doing now, and why: what's due, tests coming up, flashcards, weak spots and your next class. One press starts it.
- **🧑‍🏫 Work it out with me:** type, paste or photograph a problem and press the button under the message box. DAJ splits it into small steps and you do each one. Ask for a nudge, a hint or the step itself.
- **🎯 Practice exam** (in a class's Studio): multiple choice, calculations and written answers from your own files, with a clock if you want one. DAJ marks it, shows your weak topics, and what you miss comes back as flashcards.
- **DAJ does the arithmetic itself** in exams and the tutor, and checks units: 1.59 kHz and 1591 Hz are the same answer.
- **🔗 Linked notes** (in a class's Studio): short notes that link to each other, with a map. Save them as files, and Obsidian can open them too. You don't need Obsidian.
- **🔎 Find anything:** press Ctrl+K to jump to a class, chat, file or tool.
- **Better answers:** shorter, with the answer first, real typeset formulas, and a plain "Your files don't cover this" when they don't.
- **An example beside your work** now picks the right number (lab 3, not lab 4), and "help me with my lab 3 report" works too.
- **Fixed:** a full disk during a download no longer closes DAJ.
- The AI can still write a bad question or a wrong step, so check anything important against your files. Exams and lessons take one to three minutes to make, or longer without a graphics card.

**New in 0.3.8**
- **Numbers in answers open the exact spot in your file.** In a class chat, or when you attach a file, a small number follows each sentence DAJ found in your files. Press it, and the file opens beside the chat at that part, marked in yellow. PDFs open on the right page.
- **The AI can't make a number up.** DAJ adds them itself by comparing words, figures and units, so 250 kPa never points at 250 MPa.
- **No number means check it.** DAJ didn't find that sentence in the text it read. It may be general knowledge, the AI's own working, or a mistake.
- It works in chats you already have, with every model, in study guides too.
- It compares words, not meaning, so it can miss a sentence the AI reworded a lot. On scans it opens the page, without the yellow mark.

**New in 0.3.7**
- **Notability:** turn on Notability's auto-backup to Google Drive, OneDrive, Dropbox or Box as PDF, and add its `Notability` folder in **Organize files**. Each subject folder tells DAJ the class, so a subject named after a class is sorted without asking. [How to set it up](https://github.com/danieltakesgoodcare-ops/daj/blob/main/docs/guide.md#notes-from-squid-notability-google-drive-or-onedrive)
- Make a `My Notability notes` folder in a class folder to keep that class's notes together with their own names.
- A note Notability backs up again without changes isn't copied twice. One you wrote more in is saved beside the old one.
- Notes backed up in Notability's own `.note` format are skipped, and DAJ says how to switch the backup to PDF.

**New in 0.3.6**
- **Say what you're working on** in a class chat, such as "I'm working on the topic 6 essay for STG-242". If your reference folders have an example of it, DAJ shows it beside the chat, half and half. Say "need help on it" later and it comes back.
- **Read-only:** examples can't be edited, opened in other apps, copied or saved from DAJ. They're there to look at.
- **Full screen** shows only the example, and **Own window** opens an Examples window to keep beside any app or AI you like, with its own search.

**New in 0.3.5**
- **👥 Shared space** on each class page: like a shared NotebookLM notebook, with no account. You and your classmates pick one folder you share in Google Drive, OneDrive or Dropbox. Everyone's chats and Studio items for that class show up for everyone, under **Shared with you**, with their name, and your class chats read them too.
- **Read-only for everyone else:** only you can change your chats, and you can't change theirs. Class files never go in the folder, only the text of chats.
- It keeps itself up to date every 10 minutes, or press **Check now**. Untick **Share my chats** to only read, or press **Leave**.

**New in 0.3.4**
- **A checkbox on every due date.** Check an assignment off when you've handed it in: it leaves the class page and comes off the Google Calendar, Google Tasks and iCloud Calendar that DAJ sends due dates to. Un-check it to bring it back. Done ones are under **✓ done** at the bottom of the list.
- **Halo's "Submitted" checks it off by itself.**
- **Less clutter:** weekly participation and attendance, which usually need no hand-in, are one item for all your classes on the **All classes** page and in your planners, instead of one per class.
- **Fixed:** **Add** under Due dates opened an empty box since 0.3.2. It shows Connect Halo again.
- **Fixed:** Halo items with no name (shown as "0ptsDue in 23 Days…") are left out.

**New in 0.3.3**
- **No more "-2" copies of Squid notes.** Squid writes a new date into a PDF every time it exports it, so DAJ thought notes it had already filed were new, and saved a second copy named like `Homework 1-2.pdf`. DAJ now ignores that date when it checks, and never puts a second copy of a note in your Squid notes folder. If you already have "-2" copies, they are safe to delete once you've checked they match.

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
