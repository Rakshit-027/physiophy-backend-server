const express = require('express');
const router = express.Router();
const Patient = require('../models/Patient');
const Booking = require('../models/Booking');
const Physiotherapist = require('../models/Physiotherapist');
const { protect: auth } = require('../middleware/authMiddleware');

// Import S3 upload configuration (replaces local multer storage)
const { uploadProfilePicture } = require('../config/s3Upload');

// Optional auth middleware for profile viewing
const optionalAuth = (req, res, next) => {
  let token;
  
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      token = req.headers.authorization.split(' ')[1];
      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded;
    } catch (err) {
      // Continue without auth
    }
  }
  
  next();
};

// ============ NOTE: Local file storage has been replaced with AWS S3 ============
// The old multer.diskStorage configuration has been removed.
// All uploads now go directly to S3 bucket configured in config/s3Upload.js
// File URLs returned are now S3 URLs instead of local paths.
// ================================================================================

// Get patient profile (now with optional auth for chat access)
router.get('/patients/:phoneNumber', optionalAuth, async (req, res) => {
  try {
    const patient = await Patient.findOne({ phoneNumber: req.params.phoneNumber });
    if (!patient) {
      return res.status(404).json({ success: false, msg: 'Patient not found' });
    }
    
    // Handle profile picture URL
    // Since bucket has Block Public Access, store the S3 key instead of full URL
    // The URL will be accessed directly by the client (which can be public or require pre-signed URLs)
    let profilePictureUrl = null;
    if (patient.profilePicture) {
      // If it's already an S3 URL, return as-is
      // Client-side will need to handle any access restrictions
      profilePictureUrl = patient.profilePicture;
      
      console.log('📸 Patient profile picture URL:', profilePictureUrl);
    }
    
    // Send patient data with profilePicture field (null if not set)
    res.json({
      success: true,
      ...patient.toObject(),
      profilePicture: profilePictureUrl
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// Update patient profile (with image upload)
router.put('/patients/:phoneNumber', auth, uploadProfilePicture.single('profilePicture'), async (req, res) => {
  try {
    console.log('Patient profile update request for:', req.params.phoneNumber);
    console.log('File received:', req.file);
    
    const {
      fullName,
      dateOfBirth,
      gender,
      medicalHistory,
      conditionDetails,
      addresses,
      emergencyContact,
      preferredLanguage,
      notificationPreferences,
      referredDoctorPhone,
      referredDoctorName,
    } = req.body;

    // Build profile fields object
    const profileFields = {
      phoneNumber: req.params.phoneNumber, // Ensure phoneNumber is included
      fullName,
      dateOfBirth,
      gender,
      medicalHistory,
      conditionDetails,
      addresses,
      emergencyContact,
      preferredLanguage,
      notificationPreferences,
      referredDoctorPhone,
      referredDoctorName,
    };

    // Handle profile picture upload from S3
    // When using multer-s3, req.file.location contains the S3 URL
    if (req.file) {
      profileFields.profilePicture = req.file.location; // S3 URL
      console.log('Profile picture uploaded to S3:', profileFields.profilePicture);
      console.log('File details:', {
        s3Url: req.file.location,
        key: req.file.key,
        originalname: req.file.originalname,
        size: req.file.size,
        bucket: req.file.bucket
      });
    }

    // Find existing patient
    let patient = await Patient.findOne({ phoneNumber: req.params.phoneNumber });

    if (patient) {
      // Update existing patient
      // Remove undefined fields to avoid overwriting with undefined
      Object.keys(profileFields).forEach(key => {
        if (profileFields[key] === undefined) {
          delete profileFields[key];
        }
      });

      patient = await Patient.findOneAndUpdate(
        { phoneNumber: req.params.phoneNumber },
        { $set: profileFields },
        { new: true }
      );
      return res.json(patient);
    } else {
      // Create new patient (make sure all required fields are provided)
      patient = new Patient(profileFields);
      await patient.save();
      res.json(patient);
    }
  } catch (err) {
    console.error('Update profile error:', err);
    
    // Handle multer errors
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ msg: 'File too large. Maximum size is 5MB.' });
      }
      return res.status(400).json({ msg: 'File upload error', error: err.message });
    }
    
    res.status(500).json({ msg: 'Server Error', error: err.message });
  }
});

// Get patient payment history
router.get('/patients/:phoneNumber/payments', auth, async (req, res) => {
  try {
    const { phoneNumber } = req.params;
    
    // Get all bookings for the patient with payment information
    const bookings = await Booking.find({ 
      patientPhone: phoneNumber 
    }).sort({ createdAt: -1 });
    
    // Fetch physiotherapist details for each booking
    const paymentHistory = await Promise.all(
      bookings.map(async (booking) => {
        const physio = await Physiotherapist.findOne({ 
          phoneNumber: booking.physioPhone 
        }).select('fullName specializations');
        
        return {
          id: booking._id,
          date: booking.date,
          time: booking.time,
          amount: booking.charges,
          paymentMethod: booking.paymentMethod,
          paymentStatus: booking.paymentStatus,
          paymentId: booking.paymentId,
          bookingStatus: booking.status,
          serviceType: booking.serviceType,
          duration: booking.duration,
          createdAt: booking.createdAt,
          physiotherapist: {
            name: physio?.fullName || 'Unknown',
            specialization: physio?.specializations?.[0] || 'General'
          }
        };
      })
    );
    
    // Calculate payment summary
    const totalPaid = paymentHistory
      .filter(payment => payment.paymentStatus === 'done')
      .reduce((sum, payment) => sum + payment.amount, 0);
    
    const pendingPayments = paymentHistory
      .filter(payment => payment.paymentStatus === 'pending')
      .reduce((sum, payment) => sum + payment.amount, 0);
    
    res.json({
      payments: paymentHistory,
      summary: {
        totalPaid,
        pendingPayments,
        totalTransactions: paymentHistory.length
      }
    });
  } catch (err) {
    console.error('Error fetching payment history:', err.message);
    res.status(500).json({ msg: 'Server Error', error: err.message });
  }
});

module.exports = router;