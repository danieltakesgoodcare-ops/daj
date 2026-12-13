# DAJ on a Chromebook

DAJ runs on a Chromebook in its Linux environment, a safe space that Chromebooks have built in for apps like this. You set it up once. It takes about 20 minutes, mostly waiting for downloads.

This is a preview. Please tell us on Discord how it goes.

## Before you start

- **Your Chromebook needs an Intel or AMD processor.** Most do. Ones with a MediaTek or Qualcomm (ARM) processor can't run DAJ yet. To check, open **Settings**, then **About ChromeOS**, then **Diagnostics**: the processor (CPU) is named at the top.
- **8 GB of memory or more.** With 4 GB, the AI is too big to run.
- **About 15 GB of free space** for the Linux environment, DAJ and its AI.
- **A school-managed Chromebook may not allow Linux.** If you can't find the setting below, that's why. Use your own Chromebook instead.

## 1. Turn on Linux

1. Open **Settings**, then **About ChromeOS**, then **Developers**.
2. Next to **Linux development environment**, click **Set up**, then **Next**.
3. When it asks for a disk size, choose **Custom** and pick **15 GB** or more. Click **Install**.
4. Wait a few minutes. A black **Terminal** window opens when it's done. Leave it open for step 3.

## 2. Install DAJ

1. In Chrome, open [the latest release](https://github.com/danieltakesgoodcare-ops/daj/releases/latest) and download `DAJ-<version>-linux.deb`.
2. Open the **Files** app, go to **Downloads**, and double-click the file you downloaded.
3. Click **Install**. It takes a minute or two, and the Chromebook tells you when it's done.

## 3. Get the AI

1. Click in the **Terminal** window. (If you closed it, find **Terminal** in your apps and open it.)
2. Type `daj-get-model` and press **Enter**.
3. It downloads the AI once, about 3.3 GB. Keep the lid open until it says **The AI model is ready**. If it stops, type `daj-get-model` again and it carries on.

## 4. Open DAJ

Open your apps (the circle in the corner of the screen). DAJ is in the **Linux apps** folder. Right-click it and choose **Pin to shelf** to keep it handy.

## A few things to know

- **Let DAJ use your folders.** DAJ can only see folders you share with Linux. In the **Files** app, right-click a folder (for example your class folders, or a Google Drive folder) and choose **Share with Linux**. In DAJ, shared folders are under `/mnt/chromeos`.
- **Recording lectures and talking to DAJ need the microphone.** Open **Settings**, **About ChromeOS**, **Developers**, **Linux development environment**, and turn on **Allow Linux to access your microphone**.
- **The AI is slower than on a laptop with a graphics card,** because Linux on a Chromebook uses only the processor. Short questions work best. Close other tabs if it feels slow.
- **Updates come by themselves.** DAJ downloads small updates and puts them in when you close it. Now and then a release changes DAJ's AI programs. Then DAJ shows a banner instead: download the new `.deb` and double-click it, as in step 2. Your chats and settings stay.
- **Google sign-in, online models and iCloud Calendar stay off for now.** They save a password or key, and the Chromebook's Linux environment has no locked place to keep one yet. Everything else works.
- **iPhone photos** (HEIC) can't be opened yet. On the iPhone, open **Settings**, **Camera**, **Formats**, and choose **Most Compatible**.
- **Your data** is in your Linux files, in a hidden folder named `.config/DAJ`.

## Remove DAJ

Open your apps, right-click **DAJ**, and choose **Uninstall**. To remove your chats and settings too, open **Files**, go to **Linux files**, press **Ctrl + .** to show hidden folders, and delete `.config/DAJ`. To remove Linux and everything in it, go to the **Developers** settings and click **Remove** next to **Linux development environment**.
