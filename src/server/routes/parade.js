'use strict';

const express = require('express');
const { getDocs, getDoc } = require('../../firebase');
const { generateParadeState } = require('../../formatter');

const router = express.Router();

function parseDate(s) {
  return new Date(2000 + parseInt(s.slice(4,6)), parseInt(s.slice(2,4)) - 1, parseInt(s.slice(0,2)));
}
function computeDayNumber(startDate, date) {
  return Math.max(1, Math.floor((parseDate(date) - parseDate(startDate)) / 86400000) + 1);
}

// GET /api/parade/:exerciseId/:date — generate parade state text
router.get('/:exerciseId/:date', async (req, res) => {
  try {
    const { exerciseId, date } = req.params;

    const [exercise, personnel, statuses, allProfiles, dailyStateRaw] = await Promise.all([
      getDoc('exercises', exerciseId),
      getDocs('personnel', [['exerciseIds', 'array-contains', exerciseId]]),
      getDocs('statuses',  [['exerciseId', '==', exerciseId], ['date', '==', date]]),
      getDocs('medicalProfiles'),
      getDoc('dailyState', `${exerciseId}_${date}`),
    ]);

    if (!exercise) return res.status(404).json({ error: 'Exercise not found' });

    const personnelIds = new Set(personnel.map(p => p.id));
    const profiles = allProfiles.filter(p => personnelIds.has(p.personnelId) && p.active);

    const dayNumber = computeDayNumber(exercise.startDate, date);
    const dailyState = {
      date,
      dayNumber,
      attachments: dailyStateRaw?.attachments || [],
      detachments: dailyStateRaw?.detachments || [],
    };

    const text = generateParadeState({ exercise, personnel, dailyState, personnelStatuses: statuses, medicalProfiles: profiles });

    // Return plain text or JSON based on Accept header
    if (req.headers.accept?.includes('text/plain')) {
      res.type('text').send(text);
    } else {
      res.json({ text, locked: dailyStateRaw?.locked || false, generatedAt: new Date().toISOString() });
    }
  } catch (err) {
    console.error('Parade generation error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
