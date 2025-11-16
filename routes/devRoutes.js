const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const Physiotherapist = require('../models/Physiotherapist');

// Dev quick signup endpoint (creates account and returns token)
router.post('/register', async (req, res) => {
  const { phoneNumber, role, fullName } = req.body;

  if (!phoneNumber || !role) {
    return res.status(400).json({ error: 'Phone number and role are required' });
  }

  try {
    let user;
    
    // Check if user with this phone number already exists
    const patientExists = await Patient.findOne({ phoneNumber });
    const doctorExists = await Doctor.findOne({ phoneNumber });
    const physioExists = await Physiotherapist.findOne({ phoneNumber });
    
    if ((role === 'patient' && patientExists) || 
        (role === 'doctor' && doctorExists) || 
        (role === 'physiotherapist' && physioExists)) {
      return res.status(409).json({ error: 'User with this phone number already exists' });
    }

    // Create new user based on role
    if (role === 'patient') {
      user = new Patient({
        phoneNumber,
        fullName: fullName || 'Dev Patient',
        verified: true
      });
    } else if (role === 'doctor') {
      const { specialization, clinicName, registrationNumber, email, profilePicture } = req.body;
      
      user = new Doctor({
        phoneNumber,
        fullName: fullName || 'Dev Doctor',
        specialization: specialization || 'General',
        clinicName: clinicName || 'Dev Clinic',
        registrationNumber: registrationNumber || 'DEV123456',
        email: email || 'devdoctor@example.com',
        profilePicture: profilePicture || 'https://i.pravatar.cc/300',
        verified: true,
        approvalStatus: 'approved'
      });
    } else if (role === 'physiotherapist') {
      const { qualifications, specializations, hourlyRate, availableHours, location } = req.body;
      
      user = new Physiotherapist({
        phoneNumber,
        fullName: fullName || 'Dev Physio',
        qualifications: qualifications || 'BPT, MPT',
        specializations: specializations || 'Sports Injury',
        hourlyRate: hourlyRate || 500,
        availableHours: availableHours || '9AM-5PM',
        location: location || {
          lat: 28.6139,
          lng: 77.2090
        },
        // Set required signup fields
        signupStep: 5,
        phoneVerified: true,
        applicationStatus: 'verified',
        // Basic details (Step 2)
        gender: 'other',
        dateOfBirth: new Date('1990-01-01'),
        email: `devphysio${Date.now()}@test.com`,
        qualification: 'BPT',
        yearsOfExperience: 5,
        address: 'Dev Address',
        city: 'Dev City',
        state: 'Dev State',
        pinCode: '000000',
        councilName: 'Dev Council',
        registrationNumber: `DEV${Date.now()}`,
        registrationYear: new Date().getFullYear(),
        // Bank details (Step 3)\n        accountHolder: fullName || 'Dev Physio',
        bankName: 'Dev Bank',
        accountNumber: '1234567890',
        ifscCode: 'DEVBANK01',
        pan: 'DEVPAN12345',
        // Documents (Step 4)\n        degreeCertificate: 'dev-degree.pdf',
        registrationCertificate: 'dev-registration.pdf',
        idProof: 'dev-id.pdf',
        addressProof: 'dev-address.pdf',
        // Verification status
        verified: true,
        approvalStatus: 'approved'
      });
    } else {
      return res.status(400).json({ error: 'Invalid role' });
    }

    // Save the user
    await user.save();
    console.log(`Dev ${role} created:`, phoneNumber);

    // Generate token
    const token = jwt.sign(
      { 
        phoneNumber, 
        role,
        userId: user._id
      }, 
      process.env.JWT_SECRET, 
      { expiresIn: '7d' }
    );

    res.status(201).json({ 
      message: `Dev ${role} account created successfully`,
      token
    });
  } catch (error) {
    console.error('Error creating dev user:', error);
    res.status(500).json({ error: `Error creating dev user: ${error.message}` });
  }
});

// Dev endpoint to test multi-step physio signup flow (Step 1 only)
router.post('/physio-step1-only', async (req, res) => {
  const { phoneNumber } = req.body;

  if (!phoneNumber) {
    return res.status(400).json({ error: 'Phone number is required' });
  }

  try {
    // Check if physio already exists
    let physio = await Physiotherapist.findOne({ phoneNumber });

    if (!physio) {
      // Create new physio at Step 1
      physio = new Physiotherapist({
        phoneNumber,
        otp: '123456', // Dev OTP
        otpExpiry: new Date(Date.now() + 10 * 60 * 1000),
        signupStep: 1,
        phoneVerified: false,
        applicationStatus: 'in_progress'
      });

      await physio.save();
      console.log('[devRoutes] Dev physio Step1 created:', phoneNumber, 'ID:', physio._id.toString());

      // Verify the record was created
      const verifyPhysio = await Physiotherapist.findById(physio._id);
      console.log('[devRoutes] Verification - record found:', verifyPhysio ? 'Yes' : 'No');
    }

    res.status(201).json({
      success: true,
      message: 'Dev physio Step 1 account created',
      physioId: physio._id.toString(),
      phoneNumber: physio.phoneNumber,
      testOtp: '123456'
    });
  } catch (error) {
    console.error('[devRoutes] Error in physio-step1-only:', error);
    res.status(500).json({ error: `Error: ${error.message}` });
  }
});

module.exports = router;