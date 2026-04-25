'use strict';

const express = require('express');
const { getDocs, getDoc, updateDoc, setDoc } = require('../../firebase');

const router = express.Router();

// GET /api/pending?exerciseId=xxx&date=xxx
router.get('/', async (req, res) => {
  try {
    const filters = [['status', '==', 'PENDING']];
    if (req.query.exerciseId) filters.push(['exerciseId', '==', req.query.exerciseId]);
    if (req.query.date)       filters.push(['date',       '==', req.query.date]);

    const reports = await getDocs('pendingReports', filters);
    reports.sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1));
    res.json(reports);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/pending/:id/approve — approve a pending report
router.put('/:id/approve', async (req, res) => {
  try {
    const report = await getDoc('pendingReports', req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found' });
    if (report.status !== 'PENDING') return res.status(400).json({ error: 'Report already resolved' });

    // Write the status
    const statusId = `${report.exerciseId}_${report.date}_${report.personnelId}`;
    const statusData = {
      personnelId: report.personnelId,
      exerciseId:  report.exerciseId,
      date:        report.date,
      status:      report.reportType,
    };
    if (report.reportType === 'MA' || report.reportType === 'RSO') {
      statusData.maTime     = report.maTime;
      statusData.maLocation = report.maLocation;
    }
    if (report.reportType === 'LEAVE') {
      statusData.leaveType      = report.leaveType;
      statusData.leaveDateRange = report.leaveDateRange;
    }

    await Promise.all([
      setDoc('statuses', statusId, statusData),
      updateDoc('pendingReports', req.params.id, {
        status: 'APPROVED',
        reviewedAt: new Date().toISOString(),
        reviewedBy: req.body.reviewedBy || 'dashboard',
      }),
    ]);

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/pending/:id/reject — reject a pending report
router.put('/:id/reject', async (req, res) => {
  try {
    const report = await getDoc('pendingReports', req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found' });

    await updateDoc('pendingReports', req.params.id, {
      status: 'REJECTED',
      reviewedAt: new Date().toISOString(),
      reviewedBy: req.body.reviewedBy || 'dashboard',
      rejectReason: req.body.reason || '',
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
