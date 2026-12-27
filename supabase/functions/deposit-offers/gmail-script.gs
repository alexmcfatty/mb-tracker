// Google Apps Script. Lives in the Gmail account used for offers (script.google.com), NOT in Supabase.
// Every 5 minutes it passes new forwarded emails to the deposit-offers function, then permanently deletes them.
// Only touches emails sent to a "+code" address. Anything else in the mailbox (your normal mail, Google security alerts) is never sent or deleted.
//
// Setup:
//   1. Services (+) > add "Gmail API".
//   2. Project Settings > Script Properties: INBOX_SECRET = the same long random text as the Supabase secret.
//   3. Run setup() once and allow access.
// Never paste the secret into this file: the repo is public.

const FUNCTION_URL = 'https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/deposit-offers';

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkMail').timeBased().everyMinutes(5).create();
  checkMail();
}

function checkMail() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // the last run is still going
  try {
    const props = PropertiesService.getScriptProperties();
    const secret = props.getProperty('INBOX_SECRET');
    if (!secret) throw new Error('INBOX_SECRET is not set');
    const local = Session.getEffectiveUser().getEmail().split('@')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokenRe = new RegExp(local + '\\+([a-f0-9]{16})@', 'i');
    const seen = new Set(JSON.parse(props.getProperty('SEEN') || '[]')); // normal mail already checked, so it isn't opened again
    const notOurs = [];
    const list = Gmail.Users.Messages.list('me', { q: 'in:anywhere -in:trash -in:sent -in:drafts', includeSpamTrash: true, maxResults: 300 });
    (list.messages || []).forEach(({ id }) => {
      if (seen.has(id)) { notOurs.push(id); return; }
      try {
        const msg = GmailApp.getMessageById(id);
        const headers = msg.getRawContent().split(/\r?\n\r?\n/)[0];
        const m = headers.match(tokenRe);
        if (!m) { notOurs.push(id); return; }
        const res = UrlFetchApp.fetch(FUNCTION_URL, {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          headers: { 'x-inbox-secret': secret },
          payload: JSON.stringify({
            id, token: m[1].toLowerCase(), from: msg.getFrom(), subject: msg.getSubject(),
            text: msg.getPlainBody().slice(0, 100000), html: msg.getBody().slice(0, 250000),
          }),
        });
        const tooOld = Date.now() - msg.getDate().getTime() > 3 * 86400000; // stop retrying after 3 days
        if (res.getResponseCode() === 200 || tooOld) Gmail.Users.Messages.remove('me', id);
        else console.warn('Will retry, status ' + res.getResponseCode());
      } catch (e) { console.warn('Skipped one email: ' + e.message); }
    });
    props.setProperty('SEEN', JSON.stringify(notOurs));
  } finally { lock.releaseLock(); }
}
