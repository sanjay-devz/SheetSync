# SheetSync · Fieldnote

A responsive enrollment roster and camp check-in app. It reads the supplied Excel `.xls` workbook locally, lets you make named camp lists from selected students, and tracks a custom checklist separately for each person.

## Run locally

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp /path/to/filename.xls data/enrollment.xls
.venv/bin/python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000). To load a different workbook, set `SHEETSYNC_WORKBOOK=/path/to/file.xls` before starting the app.

## Host on Vercel

The repository includes a static Vercel build (`vercel.json`). It intentionally excludes the workbook and personal records. From the project root, run `npm install` and `npm run build`, then import this repository into Vercel or deploy it with the Vercel CLI. The build output is `public/`.

Open the HTTPS deployment on your phone and add it to your home screen. Launch the installed app, tap **Import sheet**, and choose the `.xls` or `.xlsx` workbook. The sheet is parsed in the browser and is never sent to Vercel. After this first online load and import, the installed app works offline.

The imported roster and camp lists/check-ins are saved in that browser's local storage on that device. They are **not synced to other devices** and can be lost if the browser's site data is cleared or the phone is replaced. Export camp check-in CSVs regularly if you need a record elsewhere. Vercel hosts the app code only; avoid adding student data to Git or deployment artifacts.

Room number and floor appear in each student's address details. Add optional `Room Number` and `Floor` columns to the workbook to populate them; otherwise the profile shows “Not provided.”
