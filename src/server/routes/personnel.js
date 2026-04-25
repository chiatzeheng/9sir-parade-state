'use strict';

const express = require('express');
const { getDocs, getDoc, addDoc, setDoc, updateDoc, deleteDoc } = require('../../firebase');

const router = express.Router();

// GET /api/personnel?exerciseId=xxx
router.get('/', async (req, res) => {
  try {
    const { exerciseId } = req.query;
    const filters = exerciseId
      ? [['exerciseIds', 'array-contains', exerciseId]]
      : [];
    const personnel = await getDocs('personnel', filters);
    // Sort by role then name
    const roleOrder = { COMD: 0, 'ST CBT': 1, 'ST SVC': 2 };
    personnel.sort((a, b) => (roleOrder[a.role] ?? 9) - (roleOrder[b.role] ?? 9) || a.name.localeCompare(b.name));
    res.json(personnel);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/personnel — create
router.post('/', async (req, res) => {
  try {
    const { rank, name, type, role, shiftGroup, telegramUserId, exerciseIds } = req.body;
    if (!rank || !name || !type || !role) {
      return res.status(400).json({ error: 'rank, name, type and role are required' });
    }
    const id = await addDoc('personnel', {
      rank: rank.toUpperCase(),
      name: name.toUpperCase(),
      type: type.toUpperCase(), // CBT | SVC
      role: role.toUpperCase(), // COMD | ST CBT | ST SVC
      shiftGroup: shiftGroup || 'ALL', // 'A' | 'B' | 'ALL'
      telegramUserId: telegramUserId || null,
      exerciseIds: exerciseIds || [],
    });
    res.json({ id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/personnel/registry/unlinked — must be BEFORE /:id to avoid 'registry' being captured as id
router.get('/registry/unlinked', async (req, res) => {
  try {
    const entries = await getDocs('botRegistry', [['linked', '==', false]]);
    res.json(entries);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/personnel/:id
router.get('/:id', async (req, res) => {
  try {
    const person = await getDoc('personnel', req.params.id);
    if (!person) return res.status(404).json({ error: 'Not found' });
    res.json(person);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/personnel/:id — update
router.put('/:id', async (req, res) => {
  try {
    const updates = { ...req.body };
    if (updates.rank)  updates.rank  = updates.rank.toUpperCase();
    if (updates.name)  updates.name  = updates.name.toUpperCase();
    if (updates.type)  updates.type  = updates.type.toUpperCase();
    if (updates.role)  updates.role  = updates.role.toUpperCase();
    if (updates.shiftGroup) updates.shiftGroup = updates.shiftGroup.toUpperCase();
    await updateDoc('personnel', req.params.id, updates);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/personnel/:id
router.delete('/:id', async (req, res) => {
  try {
    await deleteDoc('personnel', req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Medical Profiles sub-resource ─────────────────────────────────────────────

// GET /api/personnel/registry/profiles
router.get('/registry/profiles', async (req, res) => {
  try {
    const profiles = await getDocs('medicalProfiles', [['active', '==', true]]);
    res.json(profiles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/personnel/:id/profiles
router.get('/:id/profiles', async (req, res) => {
  try {
    const profiles = await getDocs('medicalProfiles', [['personnelId', '==', req.params.id]]);
    res.json(profiles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/personnel/:id/profiles — add profile
router.post('/:id/profiles', async (req, res) => {
  try {
    const { description, isPermanent, expiryDate, dutyType } = req.body;
    if (!description) return res.status(400).json({ error: 'description is required' });

    // Fetch person details for denormalised name
    const person = await getDoc('personnel', req.params.id);
    const profileId = await addDoc('medicalProfiles', {
      personnelId:   req.params.id,
      personnelName: person ? `${person.rank} ${person.name}` : '',
      description:   description.toUpperCase(),
      isPermanent:   !!isPermanent,
      expiryDate:    expiryDate || null,
      dutyType:      dutyType || null, // 'ESI' | 'LoM' | null
      active:        true,
    });
    res.json({ id: profileId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/personnel/:id/profiles/:profileId — update
router.put('/:id/profiles/:profileId', async (req, res) => {
  try {
    await updateDoc('medicalProfiles', req.params.profileId, req.body);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/personnel/:id/profiles/:profileId
router.delete('/:id/profiles/:profileId', async (req, res) => {
  try {
    await updateDoc('medicalProfiles', req.params.profileId, { active: false });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/personnel/:personnelId/link/:tgUserId — link Telegram account
router.put('/:personnelId/link/:tgUserId', async (req, res) => {
  try {
    const tgId = parseInt(req.params.tgUserId, 10);
    const existing = await getDocs('personnel', [['telegramUserId', '==', tgId]]);
    if (existing.length > 0 && existing[0].id !== req.params.personnelId) {
      return res.status(400).json({ error: 'This Telegram account is already linked to another soldier' });
    }
    await updateDoc('personnel', req.params.personnelId, { telegramUserId: tgId });
    // Mark registry entry as linked
    const regEntries = await getDocs('botRegistry', [['telegramUserId', '==', tgId]]);
    for (const entry of regEntries) {
      await updateDoc('botRegistry', entry.id, { linked: true, linkedTo: req.params.personnelId });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// (moved to top of file — see /registry/unlinked above)

module.exports = router;
