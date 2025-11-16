const express = require('express');
const router = express.Router();
const twilio = require('twilio');
const jwt = require('jsonwebtoken');
const Patient = require('../models/Patient');
const Physiotherapist = require('../models/Physiotherapist');
const Doctor = require('../models/Doctor');

// Twilio setup
if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_VERIFY_SERVICE_SID) {
  console.error('Missing Twilio environment variables');
  process.exit(1);
}
const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

// Generate JWT
const generateToken = (id, role, phoneNumber, consultationType = null) => {
  return jwt.sign({ 
    id, 
    role, 
    phoneNumber, 
    consultationType 
  }, process.env.JWT_SECRET, {
    expiresIn: '30d',
  });
};

// Send OTP
router.post('/send-otp', async (req, res) => {
  const { phoneNumber } = req.body;
  if (!phoneNumber) {
    return res.status(400).json({ success: false, error: 'Phone number is required' });
  }
  try {
    const verification = await twilioClient.verify.v2
      .services(process.env.TWILIO_VERIFY_SERVICE_SID)
      .verifications.create({ to: phoneNumber, channel: 'sms' });
    res.json({ success: true, status: verification.status });
  } catch (error) {
    res.status(500).json({ success: false, error: `Failed to send OTP: ${error.message}` });
  }
});

// Verify OTP and Login/Signup
// DEV MODE: Bypass OTP for patient and physiotherapist
router.post('/verify-otp', async (req, res) => {
  const { phoneNumber, code, role, location } = req.body;
  if (!phoneNumber || !role) {
    return res.status(400).json({ success: false, error: 'Phone number and role are required' });
  }
  try {
    // Bypass OTP for development
    let user;
    if (role === 'patient') {
      user = await Patient.findOne({ phoneNumber });
    } else if (role === 'physiotherapist') {
      user = await Physiotherapist.findOne({ phoneNumber });
    } else if (role === 'doctor') {
      user = await Doctor.findOne({ phoneNumber });
    }

    if (user) {
      // For physiotherapist, update location if provided and missing/stale
      if (role === 'physiotherapist' && location && location.lat && location.lng) {
        const hasValidLocation = user.location && user.location.lat && user.location.lng;
        
        if (!hasValidLocation) {
          console.log('[verify-otp] Updating physiotherapist location on login:', {
            phoneNumber,
            newLocation: location
          });
          user.location = {
            lat: location.lat,
            lng: location.lng
          };
          await user.save();
        } else {
          console.log('[verify-otp] Physiotherapist already has location:', user.location);
        }
      }

      // Check if signup is incomplete (for physiotherapist)
      if (role === 'physiotherapist' && user.applicationStatus !== 'verified') {
        console.log('[verify-otp] Physiotherapist signup incomplete, applicationStatus:', user.applicationStatus, 'signupStep:', user.signupStep);
        // Return action: 'resume_signup' with physioId so frontend can resume
        res.json({ 
          success: true, 
          action: 'resume_signup',
          physioId: user._id.toString(),
          currentStep: user.signupStep || 1
        });
      } else {
        // Signup complete, allow login
        const token = generateToken(user._id, user.role, user.phoneNumber, user.consultationType);
        res.json({ success: true, token, user: { id: user._id, fullName: user.fullName, role: user.role, consultationType: user.consultationType } });
      }
    } else {
      // If user does not exist, signal frontend to start signup
      res.json({ success: true, action: 'signup' });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: `Failed to verify OTP: ${error.message}` });
  }
});

// Register User (remains the same)
router.post('/register', async (req, res) => {
  const { 
    phoneNumber, 
    role, 
    fullName, 
    qualifications, 
    specialization, 
    hourlyRate, 
    availableHours, 
    location, 
    clinicName, 
    registrationNumber, 
    email, 
    profilePicture,
    dateOfBirth,
    gender,
    addresses,
    consultationType, // New field for patient consultation type
    referredDoctorPhone,
    referredDoctorName
  } = req.body;
  
  if (!phoneNumber || !role || !fullName) {
    return res.status(400).json({ success: false, error: 'Phone number, role, and full name are required' });
  }
  
  try {
    let newUser;
    if (role === 'patient') {
      newUser = new Patient({ 
        phoneNumber, 
        fullName, 
        role,
        dateOfBirth: dateOfBirth || undefined,
        gender: gender || undefined,
        addresses: addresses || undefined,
        consultationType: consultationType || undefined, // Store consultation type
        referredDoctorPhone: referredDoctorPhone || undefined,
        referredDoctorName: referredDoctorName || undefined
      });
    } else if (role === 'physiotherapist') {
      newUser = new Physiotherapist({ 
        phoneNumber, 
        fullName, 
        qualifications, 
        specializations: specialization, 
        hourlyRate, 
        availableHours, 
        location, 
        role 
      });
    } else if (role === 'doctor') {
      newUser = new Doctor({ 
        phoneNumber, 
        fullName, 
        specialization, 
        clinicName, 
        registrationNumber, 
        email, 
        profilePicture, 
        role, 
        status: 'pending' 
      });
    }
    if (!newUser) {
      return res.status(400).json({ success: false, error: 'Invalid role' });
    }
    await newUser.save();
    const token = generateToken(newUser._id, newUser.role, newUser.phoneNumber, newUser.consultationType);
    res.json({ 
      success: true, 
      token, 
      user: { 
        id: newUser._id, 
        fullName: newUser.fullName, 
        role: newUser.role,
        phoneNumber: newUser.phoneNumber,
        consultationType: newUser.consultationType
      } 
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ success: false, error: `Failed to register user: ${error.message}` });
  }
});

module.exports = router;
