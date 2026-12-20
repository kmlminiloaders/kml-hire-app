// Embed the browser source verbatim so the Worker bundler does not inject its helpers into it.
export const hireDraftClientScript = String.raw`
function createHireDraftSync({db, call, read, apply, active, hasSignature, store, show}) {
 const states = db.hireDraftSync ??= {};
 const online = new Map();
 let running = false;
 let timer;

 function schedule(delay = 650) {
  clearTimeout(timer);
  timer = setTimeout(run, delay);
 }

 function state(id, stage) {
  return states[id + ':' + stage] ??= {revision:0};
 }

 function changed(id, stage) {
  const s = state(id, stage);
  s.initialized = true;
  s.editId = crypto.randomUUID();
  const saved = store();
  show(id, saved ? (s.conflict ? 'Another device saved a different draft. Your copy is kept here.' : 'Draft saved on this device. Waiting to sync.') : 'Draft is only in this open form. Free up device storage and try again.', s.conflict);
  schedule();
  return saved;
 }

 function open(id, stage) {
  if (!id) return;
  const s = state(id, stage);
  // A draft from an earlier release may already contain unfinished work.
  if (!Object.hasOwn(s, 'initialized')) {
   s.initialized = true;
   // New drafts are registered by changed() before they can be uploaded.
   if (!s.editId && read(id, stage)) s.editId = crypto.randomUUID();
   store();
  }
  show(id, 'Checking for a cloud draft…', s.conflict);
  schedule(0);
 }

 function conflict(id, s, remote) {
  s.conflict = true;
  if (remote) online.set(id, remote);
  store();
  show(id, 'Another device saved a different draft. Your copy is kept here. Choose which copy to use.', true);
 }

 async function sync(id, stage, s) {
  const path = '/api/hire-drafts/' + encodeURIComponent(id);
  const remote = await call(path);
  if (remote.stage !== stage) {
   if (s.editId) s.retained = read(id, stage);
   delete s.editId;
   delete s.attempt;
   delete s.conflict;
   store();
   if (id === active()?.id) {
    if (hasSignature()) {
     show(id, 'Another device recorded this hire. Your form is still open. Retrieve the saved record before continuing.');
     return;
    }
    apply(id, remote);
    show(id, s.retained ? 'Hire updated on another device. The previous draft is kept in this device’s backup.' : 'Saved hire retrieved from the cloud.');
   }
   return;
  }
  online.set(id, remote);
  if (s.attempt?.editId === remote.editId && remote.editId) {
   if (s.editId === remote.editId) delete s.editId;
   delete s.attempt;
   s.revision = remote.revision;
   s.loaded = true;
   store();
  }
  if (s.conflict) {
   show(id, 'Another device saved a different draft. Your copy is kept here. Choose which copy to use.', true);
   return;
  }
  if (s.editId) {
   if (remote.revision !== s.revision || (!s.revision && remote.record && !remote.editId && !s.acceptedLegacy)) {
    conflict(id, s, remote);
    return;
   }
   const record = read(id, stage);
   if (!record) return;
   s.attempt ??= {record, stage, revision:s.revision, editId:s.editId};
   const attempt = s.attempt;
   if (!store()) return;
   show(id, 'Syncing draft…');
   const result = await call(path, {method:'POST', body:JSON.stringify(attempt)});
   s.revision = result.revision;
   s.loaded = true;
   if (s.editId === attempt.editId) delete s.editId;
   delete s.attempt;
   store();
   if (s.editId) schedule(0);
  } else if (remote.revision !== s.revision || (!s.loaded && remote.record)) {
   if (id !== active()?.id) return;
   if (hasSignature()) {
    conflict(id, s, remote);
    return;
   }
   s.loaded = true;
   s.revision = remote.revision;
   if (remote.record) apply(id, remote);
   store();
  }
  show(id, s.editId ? 'Draft saved on this device. Waiting to sync.' : (s.revision || remote.record) ? 'Draft saved to cloud.' : 'Connected. Changes will save on this device and sync to the cloud.');
 }

 async function run() {
  if (running || document.hidden) return;
  const selected = active();
  const pending = Object.entries(states).filter(([,s]) => s.editId && !s.conflict);
  const keys = new Set([...(selected ? [selected.id + ':' + selected.stage] : []), ...pending.map(([key]) => key)]);
  running = true;
  try {
   for (const key of keys) {
    const [id,stage] = key.split(':');
    const s = state(id, stage);
    try { await sync(id, stage, s); }
    catch (e) {
     if (e.status === 409) {
      online.delete(id);
      conflict(id, s);
     } else {
      show(id, 'Draft sync paused. ' + e.message, s.conflict);
     }
    }
   }
  } finally { running = false; }
 }

 async function resolve(keepLocal) {
  const selected = active();
  if (!selected) return;
  const {id,stage} = selected;
  const s = state(id, stage);
  const remote = online.get(id);
  if (!s.conflict || remote?.stage !== stage) { schedule(0); return; }
  if (!keepLocal && stage==='collection' && hasSignature()) {
   show(id, 'Pending signing progress protected. Cannot replace this form with a cloud draft.', true);
   return;
  }
  if (keepLocal && !read(id, stage)) return;
  const message = keepLocal ? 'Replace the cloud draft with this device’s copy?' : 'Replace this device’s unfinished draft with the cloud copy? Any unsigned signature and acceptance will be cleared.';
  if (!confirm(message)) return;
  s.revision = remote.revision;
  s.loaded = true;
  s.initialized = true;
  delete s.attempt;
  delete s.conflict;
  if (keepLocal) {
   s.editId = crypto.randomUUID();
   // The legacy copy has no revision. An explicit decision may replace it.
   s.acceptedLegacy = !remote.revision;
  } else {
   if (s.editId) s.retained = read(id, stage);
   delete s.editId;
   apply(id, remote);
  }
  store();
  schedule(0);
 }

 function completed(id, stage) {
  delete states[id + ':' + stage];
  online.delete(id);
 }

 function submission(id, stage) {
  const s = state(id, stage);
  return s.conflict ? null : {draftRevision:s.revision, draftEditId:s.attempt?.editId};
 }

 return {open, changed, resolve, run, completed, submission};
}
`;
