'use strict';

const express = require('express');
const { getDoc, setDoc, getDocs } = require('../../firebase');
const { generateParadeState } = require('../../formatter');

const router = express.Router();

// ── GET /api/ops/config ────────────────────────────────────────────────────────
router.get('/config', async (req, res) => {
  try {
    const config = await getDoc('opsConfig', 'main');
    res.json(config || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /api/ops/config ────────────────────────────────────────────────────────
router.put('/config', async (req, res) => {
  try {
    const { unitName, abbreviation, startDate, opsRequirement } = req.body;
    if (!unitName || !startDate) {
      return res.status(400).json({ error: 'unitName and startDate are required' });
    }
    await setDoc('opsConfig', 'main', {
      unitName:       unitName.toUpperCase(),
      abbreviation:   (abbreviation || '').toUpperCase(),
      startDate,
      submitTime:     '0800',
      opsRequirement: { comd: 1, cbt: 4, svc: 3 },
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/ops/parade/:date ──────────────────────────────────────────────────
// Generates the formatted parade state for OPS (uses ALL personnel, not exercise-filtered)
router.get('/parade/:date', async (req, res) => {
  try {
    const { date } = req.params;

    const config = await getDoc('opsConfig', 'main');
    if (!config) return res.status(404).json({ error: 'OPS not configured' });

    // OPS uses exerciseId = 'OPS' in statuses & dailyState collections
    const [personnel, statuses, allProfiles, dailyStateRaw] = await Promise.all([
      getDocs('personnel'),
      getDocs('statuses', [['exerciseId', '==', 'OPS'], ['date', '==', date]]),
      getDocs('medicalProfiles'),
      getDoc('dailyState', `OPS_${date}`),
    ]);

    // Filter only active profiles for personnel in this ops
    const personnelIds = new Set(personnel.map(p => p.id));
    const profiles = allProfiles.filter(p => personnelIds.has(p.personnelId) && p.active);

    // Build a virtual exercise object matching the formatter's expected shape
    const exercise = {
      id:           'OPS',
      name:         config.unitName,
      abbreviation: config.abbreviation,
      startDate:    config.startDate,
      submitTime:   config.submitTime || '0800',
      opsRequirement: { comd: 1, cbt: 4, svc: 3 },
    };

    const dayNumber = Math.max(1,
      Math.floor((parseDate(date) - parseDate(config.startDate)) / 86400000) + 1
    );

    const dailyState = {
      date,
      dayNumber,
      attachments:  dailyStateRaw?.attachments || [],
      detachments:  dailyStateRaw?.detachments || [],
    };

    const text = generateParadeState({
      exercise,
      personnel,
      dailyState,
      personnelStatuses: statuses,
      medicalProfiles:   profiles,
    });

    res.json({ text });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

function parseDate(s) {
  return new Date(2000 + parseInt(s.slice(4,6)), parseInt(s.slice(2,4)) - 1, parseInt(s.slice(0,2)));
}

module.exports = router;
