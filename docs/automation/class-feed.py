"""Make one PDF per class folder, so NotebookLM can keep reading the same file.

Set SCHOOL and FEED below, then run:  python class-feed.py
Needs Python 3.10 or newer and:       python -m pip install pypdf
It only reads your class folders. It never changes or deletes your files.
"""
from pathlib import Path
import sys

SCHOOL = Path.home() / "Documents" / "My organized files" / "Spring Semester - 2027"  # has one folder per class
FEED = Path("G:/My Drive/AI Feed")  # a folder Google Drive for desktop keeps in sync


def build(folder, feed):
    from pypdf import PdfReader, PdfWriter
    out, added, skipped = PdfWriter(), 0, []
    for f in sorted(folder.rglob("*")):
        if f.suffix.lower() != ".pdf":
            continue
        try:
            reader = PdfReader(f)
            if not reader.pages:
                raise ValueError("no pages")
            out.append(reader, outline_item=str(f.relative_to(folder)))
            added += 1
        except Exception as e:  # a locked or broken PDF shouldn't stop the rest
            skipped.append(f"{f.name} ({e})")
    if added:
        feed.mkdir(parents=True, exist_ok=True)
        tmp = feed / f"{folder.name}.tmp"
        with open(tmp, "wb") as h:
            out.write(h)
        with open(tmp, "rb") as new, open(feed / f"{folder.name}.pdf", "ab") as h:
            h.truncate(0)  # same file, new pages, so Drive and NotebookLM keep the link
            h.write(new.read())
        tmp.unlink()
    return added, skipped


def main():
    if not SCHOOL.is_dir():
        sys.exit(f"Can't find {SCHOOL}. Fix the SCHOOL line at the top.")
    for folder in sorted(p for p in SCHOOL.iterdir() if p.is_dir()):
        added, skipped = build(folder, FEED)
        print(f"{folder.name}: {added} PDFs" + (f", skipped: {'; '.join(skipped)}" if skipped else ""))


if __name__ == "__main__":
    main()
