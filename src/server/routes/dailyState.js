'use strict';

const express = require('express');
const { getDocs, getDoc, setDoc, updateDoc, deleteDoc } = require('../../firebase');
const { admin } = require('../../firebase');

const router = express.Router();

// Helper: composite document ID
const stateId    = (exerciseId, date) => `${exerciseId}_${date}`;
const statusId   = (exerciseId, date, personnelId) => `${exerciseId}_${date}_${personnelId}`;

// GET /api/daily-state/:exerciseId/:date — full state for a day
router.get('/:exerciseId/:date', async (req, res) => {
  try {
    const { exerciseId, date } = req.params;
    const [dailyState, statuses] = await Promise.all([
      getDoc('dailyState', stateId(exerciseId, date)),
      getDocs('statuses', [['exerciseId', '==', exerciseId], ['date', '==', date]]),
    ]);
    res.json({
      dailyState: dailyState || { date, exerciseId, attachments: [], detachments: [], locked: false },
      statuses,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/daily-state/:exerciseId/:date — update meta (attachments, detachments)
router.put('/:exerciseId/:date', async (req, res) => {
  try {
    const { exerciseId, date } = req.params;
    const id = stateId(exerciseId, date);

    const existing = await getDoc('dailyState', id);
    if (existing?.locked) return res.status(403).json({ error: 'State is locked for this date' });

    await setDoc('dailyState', id, { exerciseId, date, ...req.body });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/daily-state/:exerciseId/:date/statuses/:personnelId — set one person's status
router.put('/:exerciseId/:date/statuses/:personnelId', async (req, res) => {
  try {
    const { exerciseId, date, personnelId } = req.params;

    const ds = await getDoc('dailyState', stateId(exerciseId, date));
    if (ds?.locked) return res.status(403).json({ error: 'State is locked for this date' });

    const id = statusId(exerciseId, date, personnelId);
    await setDoc('statuses', id, {
      personnelId,
      exerciseId,
      date,
      ...req.body,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/daily-state/:exerciseId/:date/statuses/:personnelId — reset to PRESENT
router.delete('/:exerciseId/:date/statuses/:personnelId', async (req, res) => {
  try {
    const { exerciseId, date, personnelId } = req.params;
    await deleteDoc('statuses', statusId(exerciseId, date, personnelId));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/daily-state/:exerciseId/:date/attachments — add attachment/detachment
router.post('/:exerciseId/:date/attachments', async (req, res) => {
  try {
    const { exerciseId, date } = req.params;
    const id = stateId(exerciseId, date);

    const ds = await getDoc('dailyState', id) || { attachments: [], detachments: [], exerciseId, date };
    if (ds.locked) return res.status(403).json({ error: 'State is locked' });

    const { direction, rank, name, type, fromToUnit, startDate, endDate, personnelId } = req.body;
    const entry = { rank: rank.toUpperCase(), name: name.toUpperCase(), type: type.toUpperCase(), fromToUnit, startDate, endDate, personnelId: personnelId || null };

    if (direction === 'ATTACHED') {
      ds.attachments = [...(ds.attachments || []), entry];
    } else {
      ds.detachments = [...(ds.detachments || []), entry];
    }

    await setDoc('dailyState', id, { exerciseId, date, attachments: ds.attachments, detachments: ds.detachments });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/daily-state/:exerciseId/:date/attachments/:direction/:index — remove entry
router.delete('/:exerciseId/:date/attachments/:direction/:index', async (req, res) => {
  try {
    const { exerciseId, date, direction, index } = req.params;
    const id = stateId(exerciseId, date);
    const ds = await getDoc('dailyState', id);
    if (!ds) return res.status(404).json({ error: 'Daily state not found' });
    if (ds.locked) return res.status(403).json({ error: 'State is locked' });

    const key = direction === 'ATTACHED' ? 'attachments' : 'detachments';
    ds[key] = (ds[key] || []).filter((_, i) => i !== Number(index));
    await setDoc('dailyState', id, ds);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/daily-state/:exerciseId/:date/lock — lock the state
router.put('/:exerciseId/:date/lock', async (req, res) => {
  try {
    const { exerciseId, date } = req.params;
    await setDoc('dailyState', stateId(exerciseId, date), {
      exerciseId, date, locked: true, lockedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/daily-state/:exerciseId/:date/unlock — unlock (for corrections)
router.put('/:exerciseId/:date/unlock', async (req, res) => {
  try {
    const { exerciseId, date } = req.params;
    const { reason, unlockedBy } = req.body || {};
    if (!reason) return res.status(400).json({ error: 'Unlock reason is legally required for audit' });
    
    await admin.firestore().collection('auditTrail').add({
      action: 'UNLOCK',
      target: `${exerciseId}_${date}`,
      reason,
      unlockedBy: unlockedBy || 'dashboard',
      timestamp: admin.firestore.FieldValue.serverTimestamp()
    });

    await updateDoc('dailyState', stateId(exerciseId, date), { locked: false });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
