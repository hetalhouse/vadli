/**
 * Guest uploads for the album: a tiny Google Apps Script web app.
 *
 * The album's upload page (demo/upload.html) asks this script for an "upload slot" per file; the script makes one in a PRIVATE Drive folder (INCOMING_FOLDER_ID)
 * and hands back Google's own upload address, and the page then sends the file's bytes straight to Google, in chunks. The files never pass through this script, so even a
 * long video is fine, and nothing is public: the album does not read the Incoming folder. The owners review what arrived and move the good files into the album's folder.
 *
 * Deploy (once, signed in as the folder's owner): see the "Guest uploads" section of the repo's README. In short: script.google.com > New project > paste this file
 * (and appsscript.json's scopes) > Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone > copy the ".../exec" address into the repo
 * variable VITE_UPLOAD_URL.
 */

/** The private Drive folder the files land in. (Do not share it: the album must not read it.) */
const INCOMING_FOLDER_ID = '1Am46JEotiRw2mlpaHa4KZntLIkX4M74r'
/** The page the uploads come from (sent to Google so the browser may upload straight to it). */
const ALLOWED_ORIGIN = 'https://hetalhouse.github.io'
const MAX_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB a file
const MAX_SLOTS_PER_DAY = 600 // a ceiling on what anyone can ask for in a day
const OK_TYPE = /^(image|video)\//
const OK_EXT = /\.(jpe?g|png|gif|webp|avif|heic|heif|mov|mp4|m4v|3gp|webm)$/i

function doGet() {
  return json_({ ok: true, service: 'guest-upload' }) // (open the address in a browser to see that it is alive)
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents)
    if (req.action !== 'start') return json_({ ok: false, error: 'Unknown request' })
    const name = String(req.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150)
    const size = Number(req.size)
    const type = String(req.type || '')
    const from = String(req.from || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 60)
    if (!name) return json_({ ok: false, error: 'No file name' })
    if (!(size > 0) || size > MAX_BYTES) return json_({ ok: false, error: 'That file is empty or too big (2 GB at most)' })
    if (!OK_TYPE.test(type) && !OK_EXT.test(name)) return json_({ ok: false, error: 'Only photos and videos, please' })
    if (!takeSlot_()) return json_({ ok: false, error: 'Lots of uploads today: please try again tomorrow' })

    const stamp = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmmss')
    const mime = OK_TYPE.test(type) ? type : /\.(mov)$/i.test(name) ? 'video/quicktime' : /\.(heic|heif)$/i.test(name) ? 'image/heic' : 'application/octet-stream'
    const meta = {
      name: `${stamp}${from ? ' - ' + from : ''} - ${name}`,
      parents: [INCOMING_FOLDER_ID],
      description: `Guest upload${from ? ' from ' + from : ''}, ${new Date().toISOString()}`,
    }
    const resp = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true', {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        'X-Upload-Content-Type': mime,
        'X-Upload-Content-Length': String(size),
        Origin: ALLOWED_ORIGIN, // lets the browser talk to the session address directly (CORS)
      },
      payload: JSON.stringify(meta),
      muteHttpExceptions: true,
    })
    const headers = resp.getAllHeaders()
    const url = headers['Location'] || headers['location']
    if (resp.getResponseCode() >= 300 || !url) return json_({ ok: false, error: 'Could not start the upload (' + resp.getResponseCode() + ')' })
    return json_({ ok: true, url: url })
  } catch (err) {
    console.error(String((err && err.stack) || err)) // (to read it: Executions in the editor's left bar)
    return json_({ ok: false, error: 'Something went wrong' })
  }
}

/** Count today's slots; false once the ceiling is reached. */
function takeSlot_() {
  const lock = LockService.getScriptLock()
  lock.waitLock(10000)
  try {
    const props = PropertiesService.getScriptProperties()
    const day = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')
    const key = 'slots-' + day
    const n = Number(props.getProperty(key) || 0)
    if (n >= MAX_SLOTS_PER_DAY) return false
    props.setProperty(key, String(n + 1))
    return true
  } finally {
    lock.releaseLock()
  }
}

/** Run this once from the editor (Run > authorize) and tick EVERY permission box in Google's window: it asks for the permissions the web app needs.
 *  (Uploads answering "Something went wrong" after a deploy usually mean one box was left unticked.) */
function authorize() {
  UrlFetchApp.fetch('https://www.googleapis.com/discovery/v1/apis?name=drive')
  DriveApp.getFolderById(INCOMING_FOLDER_ID).getName()
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)
}
