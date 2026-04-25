'use strict';

/* ══════════════════════════════════════════════════════════
   API Client — thin wrappers over fetch
══════════════════════════════════════════════════════════ */
const API = {
  async _req(method, path, body) {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch('/api' + path, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || res.statusText);
    }
    return res.json();
  },
  get:    (path)        => API._req('GET',    path),
  post:   (path, body)  => API._req('POST',   path, body),
  put:    (path, body)  => API._req('PUT',    path, body),
  delete: (path)        => API._req('DELETE', path),

  // ── Exercises ──────────────────────────────────────────
  getExercises:      ()   => API.get('/exercises'),
  getActiveExercise: ()   => API.get('/exercises/config/active'),
  createExercise:    (d)  => API.post('/exercises', d),
  updateExercise:    (id, d) => API.put(`/exercises/${id}`, d),
  deleteExercise:    (id) => API.delete(`/exercises/${id}`),
  activateExercise:  (id) => API.put(`/exercises/${id}/activate`),

  // ── Personnel ──────────────────────────────────────────
  getPersonnel:       (exerciseId) => API.get(`/personnel${exerciseId ? '?exerciseId=' + exerciseId : ''}`),
  createPersonnel:    (d)          => API.post('/personnel', d),
  updatePersonnel:    (id, d)      => API.put(`/personnel/${id}`, d),
  deletePersonnel:    (id)         => API.delete(`/personnel/${id}`),
  getProfiles:        (id)         => API.get(`/personnel/${id}/profiles`),
  getProfilesAll:     ()           => API.get(`/personnel/registry/profiles`),
  addProfile:         (id, d)      => API.post(`/personnel/${id}/profiles`, d),
  updateProfile:      (pid, pfid, d) => API.put(`/personnel/${pid}/profiles/${pfid}`, d),
  deleteProfile:      (pid, pfid)  => API.delete(`/personnel/${pid}/profiles/${pfid}`),
  linkTelegram:       (pid, tgId)  => API.put(`/personnel/${pid}/link/${tgId}`),
  getUnlinked:        ()           => API.get('/personnel/registry/unlinked'),

  // ── Daily State ────────────────────────────────────────
  getDailyState:    (exId, date)           => API.get(`/daily-state/${exId}/${date}`),
  saveDailyStateMeta: (exId, date, d)      => API.put(`/daily-state/${exId}/${date}`, d),
  setStatus:        (exId, date, pid, d)   => API.put(`/daily-state/${exId}/${date}/statuses/${pid}`, { ...d, updatedBy: localStorage.getItem('commanderSignature') || 'dashboard' }),
  deleteStatus:     (exId, date, pid)      => API.delete(`/daily-state/${exId}/${date}/statuses/${pid}`),
  addAttachment:    (exId, date, d)        => API.post(`/daily-state/${exId}/${date}/attachments`, d),
  removeAttachment: (exId, date, dir, idx) => API.delete(`/daily-state/${exId}/${date}/attachments/${dir}/${idx}`),
  lockState:        (exId, date)           => API.put(`/daily-state/${exId}/${date}/lock`),
  unlockState:      (exId, date, reason) => API.put(`/daily-state/${exId}/${date}/unlock`, { reason, unlockedBy: localStorage.getItem('commanderSignature') || 'dashboard' }),

  // ── Pending ────────────────────────────────────────────
  getPending:  (exId, date) => API.get(`/pending${exId ? '?exerciseId=' + exId + (date ? '&date=' + date : '') : ''}`),
  approve:     (id)         => API.put(`/pending/${id}/approve`, { reviewedBy: localStorage.getItem('commanderSignature') || 'dashboard' }),
  reject:      (id)         => API.put(`/pending/${id}/reject`, { reviewedBy: localStorage.getItem('commanderSignature') || 'dashboard' }),

  // ── Parade ─────────────────────────────────────────────
  getParade: (exId, date) => API.get(`/parade/${exId}/${date}`),

  // ── OPS (Daily Operations) ─────────────────────────────
  getOpsConfig:  ()    => API.get('/ops/config'),
  saveOpsConfig: (d)   => API.put('/ops/config', d),
  getOpsParade:  (date)=> API.get(`/ops/parade/${date}`),
};
