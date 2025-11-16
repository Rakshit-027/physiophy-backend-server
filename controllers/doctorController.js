const Doctor = require('../models/Doctor');
const Patient = require('../models/Patient');
const jwt = require('jsonwebtoken');
const twilio = require('twilio');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
dotenv.config();

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioClient = twilio(accountSid, authToken);
const twilioPhone = process.env.TWILIO_PHONE_NUMBER;

// In-memory OTP store (use Redis for production)
const otpStore = {};

module.exports = {
  // Doctor signup (OTP initiation)
  signup: async (req, res) => {
    try {
      console.log('DEBUG: Doctor signup endpoint hit');
      const { phoneNumber, fullName, specialization, clinicName, registrationNumber, email } = req.body;
      if (!phoneNumber || !fullName) {
        return res.status(400).json({ message: 'Phone number and full name are required.' });
      }
      // BYPASS Twilio for development
      const otp = '123456';
      otpStore[phoneNumber] = { otp, expires: Date.now() + 5 * 60 * 1000, data: { phoneNumber, fullName, specialization, clinicName, registrationNumber, email } };
      res.json({ message: 'OTP bypassed for development. Use 123456.' });
    } catch (err) {
      res.status(500).json({ message: 'Error in dev signup', error: err.message });
    }
  },

  // Doctor login (OTP initiation)
  login: async (req, res) => {
    try {
      console.log('DEBUG: Doctor login endpoint hit');
      const { phoneNumber } = req.body;
      if (!phoneNumber) {
        return res.status(400).json({ message: 'Phone number required.' });
      }
      const doctor = await Doctor.findOne({ phoneNumber });
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }
      // BYPASS Twilio for development
      const otp = '123456';
      otpStore[phoneNumber] = { otp, expires: Date.now() + 5 * 60 * 1000 };
      res.json({ message: 'OTP bypassed for development. Use 123456.' });
    } catch (err) {
      res.status(500).json({ message: 'Error in dev login', error: err.message });
    }
  },

  // OTP verification (BYPASSED for development)
  verifyOtp: async (req, res) => {
    try {
      const { phoneNumber } = req.body;
      if (!phoneNumber) {
        return res.status(400).json({ message: 'Phone number required.' });
      }
      let doctor = await Doctor.findOne({ phoneNumber });
      if (!doctor) {
        // For dev, auto-create doctor if not exists
        doctor = new Doctor({ phoneNumber, fullName: 'Dev Doctor', status: 'pending' });
        await doctor.save();
      }
      const token = jwt.sign({ 
        id: doctor._id, 
        phoneNumber: doctor.phoneNumber,
        role: 'doctor' 
      }, process.env.JWT_SECRET, { expiresIn: '7d' });
      res.json({ token, doctor });
    } catch (err) {
      res.status(500).json({ message: 'OTP verification failed', error: err.message });
    }
  },

  // Doctor refers a patient
  referPatient: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const { patientId } = req.body;
      if (!patientId) {
        return res.status(400).json({ message: 'Patient ID required.' });
      }
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }
      const patient = await Patient.findById(patientId);
      if (!patient) {
        return res.status(404).json({ message: 'Patient not found.' });
      }
      // Update patient referral fields
      patient.referredBy = doctor._id;
      patient.referredDoctorName = doctor.fullName;
      await patient.save();
      // Add patient to doctor's referredPatients if not already present
      if (!doctor.referredPatients.includes(patient._id)) {
        doctor.referredPatients.push(patient._id);
        await doctor.save();
      }
      res.json({ message: 'Patient referred successfully.', patient });
    } catch (err) {
      res.status(500).json({ message: 'Referral failed', error: err.message });
    }
  },

  // Get all referred patients
  getReferredPatients: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }

      // Find patients who explicitly set this doctor in their profile
      const patientsFromProfile = await Patient.find({
        $or: [
          { referredBy: doctorId },
          { referredDoctorPhone: doctor.phoneNumber },
          { referredDoctorName: doctor.fullName }
        ]
      }).select('fullName phoneNumber dateOfBirth gender medicalHistory status profilePicture conditionDetails referredBy referredDoctorPhone referredDoctorName progress');

      // Also include any patients referenced in doctor's referredPatients array (if present)
      let patientsFromDoctor = [];
      if (doctor.referredPatients && doctor.referredPatients.length > 0) {
        patientsFromDoctor = await Patient.find({ _id: { $in: doctor.referredPatients } })
          .select('fullName phoneNumber dateOfBirth gender medicalHistory status profilePicture conditionDetails referredBy referredDoctorPhone referredDoctorName progress');
      }

      // Merge and deduplicate by _id
      const combinedMap = new Map();
      [...patientsFromProfile, ...patientsFromDoctor].forEach(p => {
        combinedMap.set(p._id.toString(), p);
      });

      const combinedPatients = Array.from(combinedMap.values());

      // Enrich with appointmentCount and lastVisit where possible (from bookings)
      const Booking = require('../models/Booking');
      const enriched = await Promise.all(combinedPatients.map(async (p) => {
        let appointmentCount = 0;
        let lastVisit = null;
        try {
          appointmentCount = await Booking.countDocuments({ patientPhone: p.phoneNumber, doctorPhone: doctor.phoneNumber });
          const lastBooking = await Booking.findOne({ patientPhone: p.phoneNumber, doctorPhone: doctor.phoneNumber }).sort({ date: -1, time: -1 });
          if (lastBooking) lastVisit = lastBooking.date || null;
        } catch (e) {
          // Non-fatal
          console.warn('Failed to compute booking stats for patient', p._id, e.message);
        }

        return {
          _id: p._id,
          fullName: p.fullName,
          phoneNumber: p.phoneNumber,
          dateOfBirth: p.dateOfBirth,
          gender: p.gender,
          profilePicture: p.profilePicture,
          medicalHistory: p.medicalHistory,
          condition: p.conditionDetails || null,
          referredBy: p.referredBy,
          referredDoctorPhone: p.referredDoctorPhone,
          referredDoctorName: p.referredDoctorName,
          appointmentCount,
          lastVisit,
          progress: p.progress
        };
      }));

      res.json({ patients: enriched });
    } catch (err) {
      console.error('Failed to fetch referred patients:', err);
      res.status(500).json({ message: 'Failed to fetch referred patients', error: err.message });
    }
  },

  // Get patient progress
  getPatientProgress: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const patientId = req.params.id;
      console.log(`Doctor ${doctorId} requesting access to patient ${patientId}`);
      
      // Validate that patientId is a valid ObjectId
      if (!mongoose.Types.ObjectId.isValid(patientId)) {
        console.log(`Invalid patientId format: ${patientId}`);
        return res.status(400).json({ message: 'Invalid patient ID format' });
      }

      // Ensure doctor is allowed to view this patient
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        console.log(`Doctor ${doctorId} not found`);
        return res.status(404).json({ message: 'Doctor not found.' });
      }
      
      // First check if patient exists at all
      const patientExists = await Patient.exists({ _id: patientId });
      if (!patientExists) {
        console.log(`Patient ${patientId} does not exist in the database`);
        return res.status(404).json({ message: 'Patient not found in database.' });
      }
      
      // Check if patient is in referredPatients array (convert ObjectIds to strings for comparison)
      const referredPatientIds = doctor.referredPatients ? doctor.referredPatients.map(id => id.toString()) : [];
      let hasAccess = referredPatientIds.includes(patientId.toString());
      console.log(`Patient in referredPatients array: ${hasAccess}. Doctor has ${referredPatientIds.length} referred patients.`);
      
      // If not in referredPatients array, check if patient has referredBy pointing to this doctor
      if (!hasAccess) {
        const patient = await Patient.findById(patientId);
        if (patient) {
          // Check if patient.referredBy matches doctor ID or phone/name
          if (patient.referredBy && patient.referredBy.toString() === doctorId.toString()) {
            hasAccess = true;
            console.log(`Patient has referredBy matching doctor ID`);
          } else if (patient.referredDoctorPhone === doctor.phoneNumber) {
            hasAccess = true;
            console.log(`Patient has referredDoctorPhone matching doctor phone`);
          } else if (patient.referredDoctorName === doctor.fullName) {
            hasAccess = true;
            console.log(`Patient has referredDoctorName matching doctor name`);
          }
        }
      }
      
      // If still no access, check if there's a booking relationship
      if (!hasAccess) {
        console.log(`Patient ${patientId} not found in doctor's referredPatients, checking bookings...`);
        const Booking = require('../models/Booking');
        const patient = await Patient.findById(patientId);
        if (patient) {
          console.log(`Checking booking relationship between doctor phone ${doctor.phoneNumber} and patient phone ${patient.phoneNumber}`);
          const bookingExists = await Booking.exists({
            doctorPhone: doctor.phoneNumber,
            patientPhone: patient.phoneNumber
          });
          hasAccess = bookingExists;
          console.log(`Booking relationship exists: ${hasAccess}`);
        }
      }
      
      // If access granted, add to referredPatients array for future access (if not already there)
      if (hasAccess && !referredPatientIds.includes(patientId.toString())) {
        console.log(`Adding patient ${patientId} to doctor's referredPatients list`);
        doctor.referredPatients = doctor.referredPatients || [];
        doctor.referredPatients.push(patientId);
        await doctor.save();
      }
      
      // Deny access if no relationship found
      if (!hasAccess) {
        console.log(`Access denied for doctor ${doctorId} to patient ${patientId}`);
        return res.status(403).json({ message: 'Access denied. No referred or booking relationship found.' });
      }
      
      console.log(`Access granted for doctor ${doctorId} to patient ${patientId}, fetching details`);
      // Fetch patient profile and progress (safely handle populate)
      const patient = await Patient.findById(patientId)
        .select('fullName dateOfBirth gender medicalHistory status profilePicture progress phoneNumber');
      
      // Only try to populate if progress.sessions exists
      try {
        if (patient?.progress?.sessions?.length > 0) {
          await patient.populate({
            path: 'progress.sessions',
            select: 'date notes exercises therapistComments milestones files images',
            options: { strictPopulate: false }
          });
        }
      } catch (populateErr) {
        console.log('Non-critical populate error:', populateErr.message);
        // Continue without populate - we still want to return the patient
      }
        
      if (!patient) {
        console.log(`Patient ${patientId} not found after access check`);
        return res.status(404).json({ message: 'Patient not found.' });
      }
      console.log(`Successfully fetched patient ${patientId} data`);
      res.json({ patient });
    } catch (err) {
      res.status(500).json({ message: 'Failed to fetch patient progress', error: err.message });
    }
  },

  // Download progress report (PDF)
  downloadProgressReport: async (req, res) => {
    // TODO: Implement PDF download
    res.status(501).json({ message: 'Not implemented' });
  },

  // Get doctor profile (used for /profile and /me)
  getProfile: async (req, res) => {
    try {
      console.log('DEBUG: /api/doctor/me hit, user:', req.user);
      const doctorId = req.user.id;
      const doctor = await Doctor.findById(doctorId).select('-__v');
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }
      res.json({ doctor });
    } catch (err) {
      res.status(500).json({ message: 'Failed to fetch profile', error: err.message });
    }
  },
  
  // Get doctor's dashboard data including stats and upcoming appointments
  getDashboardData: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }
      
      // Get bookings for referred patients
      const Booking = require('../models/Booking');
      const Patient = require('../models/Patient');
      const Physiotherapist = require('../models/Physiotherapist');
      
      // Find all patients referred by this doctor
      const referredPatients = await Patient.find({
        $or: [
          { referredBy: doctorId },
          { referredDoctorPhone: doctor.phoneNumber },
          { referredDoctorName: doctor.fullName }
        ]
      }).select('phoneNumber fullName');

      // Get phone numbers of referred patients
      const referredPatientPhones = referredPatients.map(p => p.phoneNumber);
      
      const upcomingAppointments = await Booking.find({ 
        patientPhone: { $in: referredPatientPhones },
        status: { $nin: ['completed', 'cancelled'] }
      }).sort({ date: 1, time: 1 }).limit(10);
      
      // Format appointments with additional details
      const appointmentsWithDetails = await Promise.all(
        upcomingAppointments.map(async (booking) => {
          // Make sure we have patient and physio names
          let patientName = booking.patientName;
          let physioName = booking.physioName;
          
          // Get patient name from referred patients list
          const patient = referredPatients.find(p => p.phoneNumber === booking.patientPhone);
          if (patient) {
            patientName = patient.fullName;
          } else if (!patientName) {
            const patientDoc = await Patient.findOne({ phoneNumber: booking.patientPhone });
            if (patientDoc) patientName = patientDoc.fullName;
          }
          
          if (!physioName) {
            const physio = await Physiotherapist.findOne({ phoneNumber: booking.physioPhone });
            if (physio) physioName = physio.fullName;
          }
          
          return {
            _id: booking._id,
            date: booking.date,
            time: booking.time,
            patientName: patientName || 'Unknown Patient',
            patientPhone: booking.patientPhone,
            physioName: physioName || 'Unknown Physiotherapist', 
            physioPhone: booking.physioPhone,
            serviceType: booking.serviceType,
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            duration: booking.duration
          };
        })
      );
      
      // Get stats for doctor dashboard - count referred patients
      const totalPatients = referredPatients.length;
      
      // Get today's appointments for referred patients
      const today = new Date();
      const todayFormatted = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      
      const todayAppointments = await Booking.countDocuments({
        patientPhone: { $in: referredPatientPhones },
        date: todayFormatted
      });
      
      res.json({ 
        doctor,
        stats: {
          totalPatients,
          todayAppointments
        },
        upcomingAppointments: appointmentsWithDetails
      });
    } catch (err) {
      console.error('Error fetching doctor dashboard data:', err);
      res.status(500).json({ message: 'Failed to fetch dashboard data', error: err.message });
    }
  },

  // Update doctor profile
  updateProfile: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const updateFields = {};
      const allowedFields = ['fullName', 'specialization', 'clinicName', 'registrationNumber', 'email', 'profilePicture', 'status'];
      allowedFields.forEach(field => {
        if (req.body[field] !== undefined) updateFields[field] = req.body[field];
      });
      const doctor = await Doctor.findByIdAndUpdate(doctorId, updateFields, { new: true, runValidators: true }).select('-__v');
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }
      res.json({ doctor });
    } catch (err) {
      res.status(500).json({ message: 'Failed to update profile', error: err.message });
    }
  },

  // Get all patients for doctor (both referred and from bookings)
  getAllPatients: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }

      // Get referred patients
      const referredPatients = await Patient.find({ referredBy: doctorId })
        .select('fullName phoneNumber dateOfBirth gender medicalHistory status profilePicture');
      
      // Get patients from bookings with this doctor
      const Booking = require('../models/Booking');
      
      // Find all unique patient phone numbers from bookings
      const bookings = await Booking.find({ doctorPhone: doctor.phoneNumber })
        .distinct('patientPhone');
      
      // Get patient details for these bookings
      const bookingPatients = await Patient.find({ 
        phoneNumber: { $in: bookings },
        // Exclude patients already counted as referred
        referredBy: { $ne: doctorId }
      }).select('fullName phoneNumber dateOfBirth gender medicalHistory status profilePicture');

      // Get the latest appointment for each patient
      const patientsWithAppointmentDetails = await Promise.all([
        ...referredPatients,
        ...bookingPatients
      ].map(async (patient) => {
        // Find the most recent booking for this patient
        const latestBooking = await Booking.findOne({
          patientPhone: patient.phoneNumber,
          doctorPhone: doctor.phoneNumber
        }).sort({ date: -1, time: -1 });

        // Get the physiotherapist name if there's a booking
        let physioName = '';
        if (latestBooking && latestBooking.physioPhone) {
          const Physiotherapist = require('../models/Physiotherapist');
          const physio = await Physiotherapist.findOne({ phoneNumber: latestBooking.physioPhone });
          if (physio) {
            physioName = physio.fullName;
          } else {
            physioName = latestBooking.physioName || 'Unknown';
          }
        }

        return {
          ...patient.toObject(),
          latestAppointment: latestBooking ? {
            date: latestBooking.date,
            time: latestBooking.time,
            status: latestBooking.status,
            serviceType: latestBooking.serviceType,
            physioName: physioName
          } : null,
          source: patient.referredBy && patient.referredBy.toString() === doctorId.toString() 
            ? 'referred' 
            : 'booking'
        };
      }));

      res.json({ patients: patientsWithAppointmentDetails });
    } catch (err) {
      console.error('Failed to fetch doctor patients:', err);
      res.status(500).json({ message: 'Failed to fetch patients', error: err.message });
    }
  },

  // Get all appointments for a doctor's referred patients
  getAllAppointments: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }

      const Booking = require('../models/Booking');
      const Patient = require('../models/Patient');
      const Physiotherapist = require('../models/Physiotherapist');

      // Find all patients referred by this doctor
      const referredPatients = await Patient.find({
        $or: [
          { referredBy: doctorId },
          { referredDoctorPhone: doctor.phoneNumber },
          { referredDoctorName: doctor.fullName }
        ]
      }).select('phoneNumber fullName');

      // Get phone numbers of referred patients
      const referredPatientPhones = referredPatients.map(p => p.phoneNumber);

      // Fetch all bookings for referred patients
      const bookings = await Booking.find({ 
        patientPhone: { $in: referredPatientPhones }
      }).sort({ date: -1, time: -1 });

      // Enrich bookings with patient and physio details
      const appointmentsWithDetails = await Promise.all(
        bookings.map(async (booking) => {
          let patientName = 'Unknown';
          let physioName = 'Unknown';

          // Get patient details from referred patients list
          const patient = referredPatients.find(p => p.phoneNumber === booking.patientPhone);
          if (patient) {
            patientName = patient.fullName;
          } else {
            // Fallback to database lookup
            const patientDoc = await Patient.findOne({ phoneNumber: booking.patientPhone });
            if (patientDoc) {
              patientName = patientDoc.fullName;
            } else {
              patientName = booking.patientName || 'Unknown Patient';
            }
          }

          // Get physiotherapist details
          const physio = await Physiotherapist.findOne({ phoneNumber: booking.physioPhone });
          if (physio) {
            physioName = physio.fullName;
          } else {
            physioName = booking.physioName || 'Unknown Physio';
          }

          return {
            _id: booking._id,
            date: booking.date,
            time: booking.time,
            status: booking.status,
            serviceType: booking.serviceType,
            patientName,
            patientPhone: booking.patientPhone,
            physioName,
            physioPhone: booking.physioPhone,
            doctorPhone: booking.doctorPhone,
            bookingType: booking.bookingType || 'general'
          };
        })
      );

      res.json({ 
        success: true,
        appointments: appointmentsWithDetails,
        total: appointmentsWithDetails.length
      });
    } catch (err) {
      console.error('Error fetching all appointments:', err);
      res.status(500).json({ message: 'Failed to fetch appointments', error: err.message });
    }
  },

  // Get completed appointments with progress forms for referred patients
  getCompletedAppointments: async (req, res) => {
    try {
      const doctorId = req.user.id;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found.' });
      }

      const Booking = require('../models/Booking');
      const Patient = require('../models/Patient');
      const ProgressForm = require('../models/ProgressForm');

      // Find all patients referred by this doctor
      const referredPatients = await Patient.find({
        $or: [
          { referredBy: doctorId },
          { referredDoctorPhone: doctor.phoneNumber },
          { referredDoctorName: doctor.fullName }
        ]
      }).select('phoneNumber fullName');

      // Get phone numbers of referred patients
      const referredPatientPhones = referredPatients.map(p => p.phoneNumber);

      // Find completed bookings for referred patients
      const completedBookings = await Booking.find({ 
        patientPhone: { $in: referredPatientPhones },
        status: 'completed'
      }).sort({ date: -1, time: -1 });

      // Enrich with progress form data
      const appointmentsWithProgress = await Promise.all(
        completedBookings.map(async (booking) => {
          let patientName = 'Unknown';
          let progressForm = null;

          // Get patient details from referred patients list
          const patient = referredPatients.find(p => p.phoneNumber === booking.patientPhone);
          if (patient) {
            patientName = patient.fullName;
          }

          // Try to find progress form
          const progress = await ProgressForm.findOne({ bookingId: booking._id });
          if (progress) {
            progressForm = {
              treatmentSummary: progress.treatmentSummary,
              exercisesGiven: progress.exercisesGiven,
              improvementLevel: progress.improvementLevel,
              nextSteps: progress.nextSteps,
              createdAt: progress.createdAt
            };
          }

          return {
            _id: booking._id,
            date: booking.date,
            time: booking.time,
            status: booking.status,
            type: booking.serviceType || 'General',
            patientName,
            patientPhone: booking.patientPhone,
            progressForm,
            hasProgress: !!progressForm
          };
        })
      );

      // Filter to only those with progress
      const withProgress = appointmentsWithProgress.filter(apt => apt.hasProgress);

      res.json({ 
        success: true,
        appointments: withProgress,
        total: withProgress.length
      });
    } catch (err) {
      console.error('Error fetching completed appointments:', err);
      res.status(500).json({ message: 'Failed to fetch completed appointments', error: err.message });
    }
  },
};
