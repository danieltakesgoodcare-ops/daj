# DAJ in the app stores: the plan

This is a plan, not a promise. Nothing here has been started, and nothing gets paid for, signed up for or submitted without the owner's yes. The idea is to take it slowly, one small step at a time, and ship each step through DAJ's normal updates.

## Where DAJ stands

DAJ is a desktop app built with Electron. It shows DAJ's own page in a window and runs its own programs on the computer: llama.cpp for the AI, whisper.cpp for speech-to-text, and Kokoro (through sherpa-onnx) for the voice. It downloads one 3.3 GB AI model, and it updates itself from GitHub.

That works on Windows, Mac and Linux, and on Chromebooks through Linux. App stores add rules on top, and phones can't run Electron at all.

## Chromebooks: no store needed

Chromebooks with an Intel or AMD processor can run the Linux version today. See [the Chromebook guide](chromebook.md). This costs nothing.

## Mac App Store

- **Cost:** the Apple Developer Program, $99 a year. It also lets DAJ be signed and notarized for the normal Mac download, which ends the "DAJ is damaged" and "unidentified developer" warnings. That alone may be worth it, even before the store.
- **A separate "sandboxed" build.** Store apps live in a sandbox. DAJ would need Electron's Mac App Store version, plus permissions ("entitlements") for the microphone, running its local page (a network server on 127.0.0.1), going online, and opening files you pick.
- **Every helper program signed for the sandbox:** llama-server, whisper-cli and the voice program, each with its own entitlements.
- **No self-updater in the store build.** Apple doesn't let apps download new code, and the store handles updates itself. The store build would turn DAJ's updater off. The AI model is data, not code, so downloading it is allowed.
- **Folders:** in the sandbox, DAJ can only use folders you pick, and needs to save "bookmarks" to remember them. The parts that organize class folders would need changes.
- **Review and privacy labels.** Apple reviews each version. DAJ collects nothing, which makes the privacy labels simple. DAJ's Google sign-in connects Drive and Calendar and isn't a DAJ account, so Apple's "Sign in with Apple" rule shouldn't apply. Apple decides that at review.
- **Size:** with the speech and voice files, the app is over 1 GB before the AI model. That's allowed, but it's large.

## iPhone and iPad (App Store)

- Electron doesn't run on iPhone or iPad, so this would be a **new, separate app**, not a copy of DAJ.
- The realistic first step is a small **companion app**: send photos, voice notes or files from your phone to DAJ on your computer over your home Wi-Fi, and see due dates. What the phone sends would land in DAJ's **New files**, which already exists.
- Running the AI on the phone itself would be a much bigger project, for later.
- The same $99-a-year membership covers it.

## Google Play (Android, and Chromebooks with Play)

- **Cost:** a Google Play developer account, $25 once.
- Electron doesn't run on Android either, so this is also a **new, separate app**. The same companion idea fits, and an Android app also runs on Chromebooks through the Play Store.
- **New personal accounts must run a closed test first:** at least 12 testers, opted in, for 14 days in a row, before the app can go public. Classmates and the DAJ Discord could be the testers.
- Google checks the owner's identity, and the store listing needs a privacy policy (DAJ already has one) and a data safety form.

## Who does what

| Step | Who | Cost |
|---|---|---|
| Decide whether and when to do each store | Owner | Free |
| Create the Apple Developer account, verify identity, accept Apple's agreements, pay | Owner only | $99 a year |
| Create the Google Play developer account, verify identity, accept Google's agreements, pay | Owner only | $25 once |
| Create the signing certificates and keys, and keep them safe | Owner, with step-by-step help | Free |
| Build the sandboxed Mac version, the store build switches, and the companion apps | Claude | Free |
| Write store listings, screenshots, privacy labels and the data safety form | Claude drafts, owner approves | Free |
| Find 12 testers for Google's 14-day test | Owner | Free |
| Press Submit, and answer the reviewers | Owner | Free |

Claude never creates accounts, pays, signs agreements or submits anything to a store.

## Suggested order, cheapest and safest first

1. **Linux and Chromebook** (done in this step, free). Get feedback on Discord.
2. **Apple Developer Program ($99 a year), signed Mac download.** Fixes the scary Mac warnings for everyone. A good time to turn on Mac self-updates too.
3. **Mac App Store build.** Uses the same membership. Mostly packaging work, plus the folder changes.
4. **Phone companion app**, Android first: cheaper ($25), and it also reaches Chromebooks through Play. Start the 14-day closed test early, because it takes time.
5. **iPhone companion**, with the same Apple membership.
