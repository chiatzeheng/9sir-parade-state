'use strict';

const express = require('express');
const { getDocs, getDoc, addDoc, setDoc, updateDoc, deleteDoc } = require('../../firebase');

const router = express.Router();

// GET /api/exercises — list all exercises
router.get('/', async (req, res) => {
  try {
    const exercises = await getDocs('exercises');
    exercises.sort((a, b) => (b.startDate > a.startDate ? 1 : -1));
    res.json(exercises);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/exercises — create exercise
router.post('/', async (req, res) => {
  try {
    const { name, abbreviation, startDate, endDate, totalDays, submitTime, opsRequirement } = req.body;
    if (!name || !abbreviation || !startDate) {
      return res.status(400).json({ error: 'name, abbreviation and startDate are required' });
    }
    const id = await addDoc('exercises', {
      name, abbreviation, startDate, endDate,
      totalDays: Number(totalDays) || 1,
      submitTime: submitTime || '0800',
      opsRequirement: opsRequirement || { comd: 0, cbt: 0, svc: 0 },
    });
    res.json({ id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/exercises/config/active — get active exercise (must be before /:id)
router.get('/config/active', async (req, res) => {
  try {
    const configs = await getDocs('config');
    if (!configs.length || !configs[0].activeExerciseId) {
      return res.json(null);
    }
    const ex = await getDoc('exercises', configs[0].activeExerciseId);
    res.json(ex);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/exercises/:id — get single exercise
router.get('/:id', async (req, res) => {
  try {
    const ex = await getDoc('exercises', req.params.id);
    if (!ex) return res.status(404).json({ error: 'Not found' });
    res.json(ex);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/exercises/:id — update exercise
router.put('/:id', async (req, res) => {
  try {
    await updateDoc('exercises', req.params.id, req.body);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/exercises/:id
router.delete('/:id', async (req, res) => {
  try {
    await deleteDoc('exercises', req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/exercises/:id/activate — set as the active exercise
router.put('/:id/activate', async (req, res) => {
  try {
    const ex = await getDoc('exercises', req.params.id);
    if (!ex) return res.status(404).json({ error: 'Exercise not found' });

    const configs = await getDocs('config');
    const configId = configs[0]?.id || 'main';
    await setDoc('config', configId, { activeExerciseId: req.params.id });

    res.json({ ok: true, activeExerciseId: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
