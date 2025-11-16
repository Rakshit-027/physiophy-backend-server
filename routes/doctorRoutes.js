const express = require('express');
const router = express.Router();
const doctorController = require('../controllers/doctorController');
const { protect } = require('../middleware/authMiddleware');

// Role check middleware for doctor
const requireDoctor = [
	protect,
	(req, res, next) => {
		if (req.user && req.user.role === 'doctor') return next();
		return res.status(403).json({ message: 'Access denied: doctor only.' });
	}
];

// Doctor signup/login with OTP
router.post('/signup', doctorController.signup);
router.post('/login', doctorController.login);
router.post('/verify-otp', doctorController.verifyOtp);

// Referral: Doctor refers a patient
router.post('/refer', requireDoctor, doctorController.referPatient);

// Doctor dashboard endpoints
router.get('/referred-patients', requireDoctor, doctorController.getReferredPatients);
router.get('/patients', requireDoctor, doctorController.getAllPatients);
router.get('/patient/:id/progress', requireDoctor, doctorController.getPatientProgress);
router.get('/profile', requireDoctor, doctorController.getProfile);
// Doctor dashboard: get logged-in doctor's profile (for dashboard)
router.get('/me', requireDoctor, doctorController.getProfile);
// Doctor dashboard data (profile, stats, upcoming appointments)
router.get('/dashboard', requireDoctor, doctorController.getDashboardData);
router.put('/profile', requireDoctor, doctorController.updateProfile);

// Get all appointments
router.get('/appointments', requireDoctor, doctorController.getAllAppointments);
// Get completed appointments with progress
router.get('/completed-appointments', requireDoctor, doctorController.getCompletedAppointments);

// Download progress report
router.get('/patient/:id/progress-report', requireDoctor, doctorController.downloadProgressReport);

module.exports = router;
