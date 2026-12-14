# Booking backup in Google Sheets

The website copies every booking to a private Google Sheet, usually within seconds of a UTR, an approval, a rejection, a cancellation, a cash sale or a complimentary booking. A job every 5 minutes catches everything else. If Supabase is ever lost, the sheet still has the bookings.

**The sheet holds guests' names, phone numbers and emails.** Keep it private and share it only with people who need it.

## Set it up (about 10 minutes)

1. Sign in to the event's Gmail account and open [sheets.new](https://sheets.new). Name the sheet `ONE26 bookings backup`.
2. Choose **Extensions > Apps Script**. Delete what is there, paste everything from [Code.gs](Code.gs) and save.
3. At the top, choose the function **setUp** and press **Run**. Google asks for permission because the script writes to this sheet and to your Drive. It may say the app is not verified; that is normal for your own script. Check that the account shown is yours, then continue.
4. Open the **Execution log**. It shows `BACKUP_SHEET_SECRET` and a long code. Treat the code like a password: do not send it to anyone.
5. Choose **Deploy > New deployment**, type **Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Press **Deploy** and copy the web app URL, which ends in `/exec`. "Anyone" only lets the website reach the script. Without the secret, the script changes nothing and shows nothing.
6. In Vercel, open the project's **Environment Variables** and add these for **Production**:
   - `BACKUP_SHEET_URL`: the web app URL
   - `BACKUP_SHEET_SECRET`: the long code
7. Redeploy the site, so it picks up the settings.
8. At cron-job.org, add a job for `https://<your site>/api/cron/backup` every 5 minutes, with the header `x-cron-secret`, like the other jobs. The first run copies all existing bookings.

## Use it

- **Download it:** **File > Download > Microsoft Excel** or **CSV**.
- **Nightly copies:** Google saves a dated CSV each night in the Drive folder `ONE26 booking backups`.
- **Do not edit, sort or delete rows in the `Bookings` tab.** Work in a downloaded copy instead.
- **At the gate, if the site is down:** download the sheet. Find the guest by booking code, name or phone, check that the status is `paid` or `comp`, and mark them off on your copy.
- Cancelled, rejected and expired bookings stay in the sheet. Always look at `status`.

## If something goes wrong

- **The dashboard says "Booking backup" is not running:** check that the cron-job.org job is on. If it returns 502, check the two Vercel settings.
- **You changed the script:** use **Deploy > Manage deployments > Edit > New version**. The URL stays the same. A new deployment would get a different URL.
- **Turn it off:** remove the two settings in Vercel and redeploy. Bookings are not affected.
